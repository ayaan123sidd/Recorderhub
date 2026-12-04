package com.academically.recordhub.utils

import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.telecom.PhoneAccountHandle
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import android.util.Log

data class SimSlotInfo(
    val slotIndex: Int, // 0 for SIM 1, 1 for SIM 2
    val subscriptionId: Int,
    val carrierName: String,
    val number: String?
)

object DualSimHelper {
    private const val TAG = "DualSimHelper"

    fun resolveCallSlot(context: Context, component: String, accountId: String, slots: List<SimSlotInfo>): Int? {
        if (accountId.isBlank() || slots.isEmpty()) return null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val subscriptionId = runCatching {
                val name = ComponentName.unflattenFromString(component) ?: return@runCatching null
                context.getSystemService(TelephonyManager::class.java)
                    ?.createForPhoneAccountHandle(PhoneAccountHandle(name, accountId))?.subscriptionId
            }.getOrNull()
            slots.firstOrNull { it.subscriptionId == subscriptionId }?.let { return it.slotIndex }
        }
        return slots.firstOrNull { it.subscriptionId.toString() == accountId }?.slotIndex
    }

    fun getActiveSimSlots(context: Context): List<SimSlotInfo> {
        val result = mutableListOf<SimSlotInfo>()
        try {
            val subscriptionManager = context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
            if (subscriptionManager != null) {
                val activeList = subscriptionManager.activeSubscriptionInfoList
                if (activeList != null) {
                    for (info in activeList) {
                        result.add(
                            SimSlotInfo(
                                slotIndex = info.simSlotIndex,
                                subscriptionId = info.subscriptionId,
                                carrierName = info.carrierName?.toString() ?: "Unknown Carrier",
                                number = info.number
                            )
                        )
                    }
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to inspect dual SIM subscriptions", e)
        }
        return result
    }
}
