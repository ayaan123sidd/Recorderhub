package com.academically.recordhub.utils

import android.content.Context
import com.academically.recordhub.data.remote.ActivityLogRequest
import com.academically.recordhub.data.remote.ApiConstants
import com.academically.recordhub.data.remote.RecordHubApi
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory

object ActivityTracker {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Volatile
    private var apiInstance: RecordHubApi? = null

    private fun getApi(): RecordHubApi {
        return apiInstance ?: synchronized(this) {
            apiInstance ?: Retrofit.Builder()
                .baseUrl(ApiConstants.DEFAULT_BASE_URL)
                .addConverterFactory(GsonConverterFactory.create())
                .build()
                .create(RecordHubApi::class.java)
                .also { apiInstance = it }
        }
    }

    fun log(
        context: Context,
        action: String,
        actionCategory: String,
        description: String,
        path: String,
        details: Map<String, Any>? = null
    ) {
        val prefs = context.applicationContext.getSharedPreferences("recordhub_prefs", Context.MODE_PRIVATE)
        val email = prefs.getString("counselor_email", null)?.trim()
        val token = prefs.getString("access_token", null)?.trim()
        if (email.isNullOrBlank() || token.isNullOrBlank()) return

        val name = prefs.getString("counselor_name", null)?.trim()
        val deviceLabel = "Android (${android.os.Build.MODEL})"

        scope.launch {
            try {
                getApi().logActivity(
                    "Bearer $token",
                    ActivityLogRequest(
                        userEmail = email,
                        userName = name,
                        action = action,
                        actionCategory = actionCategory,
                        description = description,
                        path = path,
                        device = deviceLabel,
                        details = details
                    )
                )
            } catch (_: Exception) {
                // Non-blocking activity tracking
            }
        }
    }
}
