package com.academically.recordhub.service

import android.app.Notification
import android.app.Service
import android.content.Context
import android.content.Intent
import android.database.ContentObserver
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.CallLog
import android.provider.MediaStore
import android.telephony.PhoneStateListener
import android.telephony.TelephonyManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.academically.recordhub.RecordHubApp
import com.academically.recordhub.utils.AppLogManager
import com.academically.recordhub.utils.CallLogScanner
import com.academically.recordhub.worker.CallSyncWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class CallObserverService : Service() {

    private val serviceScope = CoroutineScope(Dispatchers.IO)
    private var telephonyManager: TelephonyManager? = null
    private var lastState = TelephonyManager.CALL_STATE_IDLE
    private var callStartTimeMs: Long = 0
    private var incomingNumber: String = ""
    private var callLogContentObserver: ContentObserver? = null
    private var audioMediaContentObserver: ContentObserver? = null
    private var mediaScanDebounceJob: Job? = null

    private var watchdogStarted = false

    override fun onCreate() {
        super.onCreate()
        try {
            startForegroundServiceNotification()
        } catch (e: Exception) {
            AppLogManager.log("ERROR", TAG, "Error in startForeground: ${e.message}")
        }
        try {
            registerCallStateListener()
            registerCallLogContentObserver()
            registerAudioMediaObserver()
            ensureWhatsAppListenerActive()
            startWatchdog()
        } catch (e: Exception) {
            AppLogManager.log("ERROR", TAG, "Error registering listeners: ${e.message}")
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try {
            startForegroundServiceNotification()
            registerCallStateListener()
            registerCallLogContentObserver()
            registerAudioMediaObserver()
            ensureWhatsAppListenerActive()
            startWatchdog()
        } catch (e: Exception) {
            AppLogManager.log("ERROR", TAG, "Error in onStartCommand: ${e.message}")
        }
        return START_STICKY
    }

    private fun startWatchdog() {
        if (watchdogStarted) return
        watchdogStarted = true
        serviceScope.launch {
            while (true) {
                delay(60_000)
                try {
                    if (WhatsAppCallNotificationListener.isNotificationListenerEnabled(applicationContext)) {
                        if (!WhatsAppCallNotificationListener.isConnected || WhatsAppCallNotificationListener.instance == null) {
                            AppLogManager.log("INFO", TAG, "Watchdog checking WhatsAppCallNotificationListener connection. Requesting safe rebind...")
                            WhatsAppCallNotificationListener.triggerRebind(applicationContext)
                        }
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Watchdog loop error: ${e.message}")
                }
            }
        }
    }

    private fun registerCallLogContentObserver() {
        if (callLogContentObserver != null) return
        try {
            if (ContextCompat.checkSelfPermission(
                    this,
                    android.Manifest.permission.READ_CALL_LOG
                ) == android.content.pm.PackageManager.PERMISSION_GRANTED
            ) {
                val handler = Handler(Looper.getMainLooper())
                callLogContentObserver = object : ContentObserver(handler) {
                    override fun onChange(selfChange: Boolean) {
                        super.onChange(selfChange)
                        Log.i(TAG, "SIM Call Log change detected via ContentObserver. Triggering auto-scan & server sync...")
                        triggerAutoScanAndSync()
                    }
                }
                contentResolver.registerContentObserver(
                    CallLog.Calls.CONTENT_URI,
                    true,
                    callLogContentObserver!!
                )
                AppLogManager.log("INFO", TAG, "SIM CallLog ContentObserver registered successfully.")
            } else {
                Log.w(TAG, "READ_CALL_LOG permission not granted yet for ContentObserver.")
            }
        } catch (e: Exception) {
            AppLogManager.log("ERROR", TAG, "Failed to register CallLog ContentObserver: ${e.message}")
        }
    }

    private fun registerAudioMediaObserver() {
        if (audioMediaContentObserver != null) return
        try {
            val hasAudioPerm = if (Build.VERSION.SDK_INT >= 33) {
                ContextCompat.checkSelfPermission(this, android.Manifest.permission.READ_MEDIA_AUDIO) == android.content.pm.PackageManager.PERMISSION_GRANTED
            } else {
                ContextCompat.checkSelfPermission(this, android.Manifest.permission.READ_EXTERNAL_STORAGE) == android.content.pm.PackageManager.PERMISSION_GRANTED
            }
            if (!hasAudioPerm) return

            val handler = Handler(Looper.getMainLooper())
            audioMediaContentObserver = object : ContentObserver(handler) {
                override fun onChange(selfChange: Boolean) {
                    super.onChange(selfChange)
                    // Debounce slightly so the OEM dialer finishes writing/closing the new recording file
                    mediaScanDebounceJob?.cancel()
                    mediaScanDebounceJob = serviceScope.launch {
                        delay(1200)
                        try {
                            val linkedCount = CallLogScanner.scanRecentCallLogs(applicationContext)
                            if (linkedCount > 0) {
                                AppLogManager.log("SYNC", TAG, "MediaStore detected new audio; linked $linkedCount call recording(s). Uploading immediately.")
                                CallSyncWorker.enqueueImmediateSync(applicationContext)
                            }
                        } catch (e: Exception) {
                            Log.w(TAG, "Error handling audio MediaStore change: ${e.message}")
                        }
                    }
                }
            }
            contentResolver.registerContentObserver(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                true,
                audioMediaContentObserver!!
            )
            AppLogManager.log("INFO", TAG, "MediaStore Audio ContentObserver registered for instant recording sync.")
        } catch (e: Exception) {
            Log.w(TAG, "Failed to register MediaStore Audio observer: ${e.message}")
        }
    }

    private var lastAutoScanTriggerMs: Long = 0

    private fun triggerAutoScanAndSync() {
        val now = System.currentTimeMillis()
        if (now - lastAutoScanTriggerMs < 2500L) {
            Log.d(TAG, "Skipping duplicate triggerAutoScanAndSync within 2.5s debounce window.")
            return
        }
        lastAutoScanTriggerMs = now

        serviceScope.launch {
            try {
                // Fast pass (1.2s): catch call log & immediate recording
                delay(1200)
                val newCallsCount = CallLogScanner.scanRecentCallLogs(applicationContext)
                AppLogManager.log("SYNC", TAG, "Auto-scanned $newCallsCount new/updated call record(s).")
                CallSyncWorker.enqueueImmediateSync(applicationContext)

                // Secondary safety pass (5s later) for slow OEM dialers (Xiaomi/Vivo/Samsung/Cube ACR)
                delay(5000)
                val retryCount1 = CallLogScanner.scanRecentCallLogs(applicationContext)
                if (retryCount1 > 0) {
                    AppLogManager.log("SYNC", TAG, "Linked $retryCount1 additional recording(s) on 5s pass. Uploading immediately...")
                    CallSyncWorker.enqueueImmediateSync(applicationContext)
                }

                // Third safety pass (12s later) for delayed audio encoders / SAF files
                delay(12000)
                val retryCount2 = CallLogScanner.scanRecentCallLogs(applicationContext)
                if (retryCount2 > 0) {
                    AppLogManager.log("SYNC", TAG, "Linked $retryCount2 additional recording(s) on 17s pass. Uploading immediately...")
                    CallSyncWorker.enqueueImmediateSync(applicationContext)
                }
            } catch (e: Exception) {
                AppLogManager.log("ERROR", TAG, "Error auto-syncing calls: ${e.message}")
            }
        }
    }

    private fun ensureWhatsAppListenerActive() {
        try {
            if (WhatsAppCallNotificationListener.isNotificationListenerEnabled(this)) {
                WhatsAppCallNotificationListener.triggerRebind(this)
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error requesting rebind for WhatsApp listener: ${e.message}")
        }
    }

    private fun startForegroundServiceNotification() {
        try {
            val notification: Notification = NotificationCompat.Builder(this, RecordHubApp.SERVICE_CHANNEL_ID)
                .setContentTitle("RecordHub Active Monitoring")
                .setContentText("Sales call tracking active for Academically Global Healthcare Academy")
                .setSmallIcon(android.R.drawable.stat_sys_phone_call)
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build()

            if (Build.VERSION.SDK_INT >= 34) {
                try {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                    )
                } catch (e1: Exception) {
                    try {
                        startForeground(
                            NOTIFICATION_ID,
                            notification,
                            android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC or
                                    android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                        )
                    } catch (e2: Exception) {
                        startForeground(NOTIFICATION_ID, notification)
                    }
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (e: Exception) {
            AppLogManager.log("ERROR", TAG, "Failed startForegroundServiceNotification: ${e.message}")
        }
    }

    private fun registerCallStateListener() {
        try {
            if (ContextCompat.checkSelfPermission(
                    this,
                    android.Manifest.permission.READ_PHONE_STATE
                ) == android.content.pm.PackageManager.PERMISSION_GRANTED
            ) {
                telephonyManager = getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    telephonyManager?.registerTelephonyCallback(
                        mainExecutor,
                        object : android.telephony.TelephonyCallback(), android.telephony.TelephonyCallback.CallStateListener {
                            override fun onCallStateChanged(state: Int) {
                                handleCallState(state, incomingNumber)
                            }
                        }
                    )
                } else {
                    telephonyManager?.listen(callStateListener, PhoneStateListener.LISTEN_CALL_STATE)
                }
            } else {
                Log.w(TAG, "READ_PHONE_STATE permission not granted yet. Listener will activate once permission is granted.")
            }
        } catch (e: SecurityException) {
            Log.e(TAG, "SecurityException registering TelephonyManager listener: ${e.message}")
        }
    }

    private val callStateListener = object : PhoneStateListener() {
        override fun onCallStateChanged(state: Int, phoneNumber: String?) {
            super.onCallStateChanged(state, phoneNumber)
            if (!phoneNumber.isNullOrEmpty()) {
                incomingNumber = phoneNumber
            }
            handleCallState(state, incomingNumber)
        }
    }

    private fun handleCallState(state: Int, phone: String) {
        when (state) {
            TelephonyManager.CALL_STATE_RINGING -> {
                lastState = state
                callStartTimeMs = System.currentTimeMillis()
                Log.i(TAG, "Call State: RINGING from $phone")
            }
            TelephonyManager.CALL_STATE_OFFHOOK -> {
                if (lastState != TelephonyManager.CALL_STATE_RINGING) {
                    callStartTimeMs = System.currentTimeMillis()
                }
                lastState = state
                Log.i(TAG, "Call State: OFFHOOK (Active Call: $phone)")
            }
            TelephonyManager.CALL_STATE_IDLE -> {
                if (lastState == TelephonyManager.CALL_STATE_OFFHOOK || lastState == TelephonyManager.CALL_STATE_RINGING) {
                    Log.i(TAG, "SIM Call Ended (IDLE). Triggering automatic call log scan and server sync...")
                    triggerAutoScanAndSync()
                }
                lastState = state
            }
        }
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        AppLogManager.log("INFO", TAG, "Task removed from recents. Keeping CallObserverService active.")
        try {
            val restartServiceIntent = Intent(applicationContext, CallObserverService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                applicationContext.startForegroundService(restartServiceIntent)
            } else {
                applicationContext.startService(restartServiceIntent)
            }
        } catch (e: Exception) {
            Log.w(TAG, "Error in onTaskRemoved restarting service: ${e.message}")
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        try {
            serviceScope.cancel()
        } catch (_: Exception) {}
        telephonyManager?.listen(callStateListener, PhoneStateListener.LISTEN_NONE)
        callLogContentObserver?.let {
            try {
                contentResolver.unregisterContentObserver(it)
            } catch (e: Exception) {
                Log.e(TAG, "Error unregistering CallLog ContentObserver: ${e.message}")
            }
        }
        audioMediaContentObserver?.let {
            try {
                contentResolver.unregisterContentObserver(it)
            } catch (e: Exception) {
                Log.e(TAG, "Error unregistering Audio ContentObserver: ${e.message}")
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        private const val TAG = "CallObserverService"
        private const val NOTIFICATION_ID = 9001
    }
}
