package com.academically.recordhub.receiver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.telephony.TelephonyManager
import android.util.Log
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import com.academically.recordhub.utils.AppLogManager
import com.academically.recordhub.worker.CallSyncWorker

class PhoneStateReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action != TelephonyManager.ACTION_PHONE_STATE_CHANGED && action != "android.intent.action.NEW_OUTGOING_CALL") {
            return
        }

        val stateStr = intent.getStringExtra(TelephonyManager.EXTRA_STATE)
        val incomingNumber = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER) ?: ""

        Log.i(TAG, "PhoneStateReceiver received state: $stateStr for number: $incomingNumber")

        val prefs = context.getSharedPreferences("recordhub_prefs", Context.MODE_PRIVATE)
        val isLoggedIn = prefs.getBoolean("is_logged_in", false)
        if (!isLoggedIn) return

        // 1. Ensure WhatsApp Listener is active (safe, rate-limited rebind check)
        try {
            if (com.academically.recordhub.service.WhatsAppCallNotificationListener.isNotificationListenerEnabled(context)) {
                if (!com.academically.recordhub.service.WhatsAppCallNotificationListener.isConnected || com.academically.recordhub.service.WhatsAppCallNotificationListener.instance == null) {
                    com.academically.recordhub.service.WhatsAppCallNotificationListener.triggerRebind(context)
                }
            }
        } catch (_: Exception) {}

        // 2. When call ends (IDLE state), delegate scan & sync immediately to WorkManager without cancelling active uploads.
        if (stateStr == TelephonyManager.EXTRA_STATE_IDLE) {
            AppLogManager.log("SYNC", TAG, "SIM Call ended (IDLE detected via BroadcastReceiver). Enqueuing CallSyncWorker...")

            try {
                // Pass 1: Run after 1.5s for fast call & recording sync
                CallSyncWorker.enqueueImmediateSync(context, initialDelayMs = 1500L)

                // Pass 2: Secondary safety pass after 9s for slow OEM encoders
                val secondarySync = OneTimeWorkRequestBuilder<CallSyncWorker>()
                    .setInitialDelay(9, java.util.concurrent.TimeUnit.SECONDS)
                    .build()
                WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
                    "CallSyncWorkerSecondary",
                    ExistingWorkPolicy.REPLACE,
                    secondarySync
                )
            } catch (e: Exception) {
                AppLogManager.log("ERROR", TAG, "Failed to schedule CallSyncWorker from PhoneStateReceiver: ${e.message}")
            }
        }
    }

    companion object {
        private const val TAG = "PhoneStateReceiver"
    }
}
