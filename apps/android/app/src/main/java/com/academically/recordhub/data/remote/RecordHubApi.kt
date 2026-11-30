package com.academically.recordhub.data.remote

import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

data class LoginRequest(val email: String, val pass: String)
data class LoginResponse(val accessToken: String, val user: UserDto)
data class UserDto(val id: String, val email: String, val firstName: String, val lastName: String, val role: String, val organizationId: String? = null, val createdAt: String? = null)

data class BatchSyncRequest(
    val callEvents: List<CallEventDto>,
    val completedRecordingIds: List<String>? = null,
    val appVersion: String? = null,
    val deviceModel: String? = null,
    val androidVersion: String? = null
)

data class UploadUrlInfo(
    val idempotencyKey: String,
    val recordingId: String,
    val s3Key: String,
    val presignedPutUrl: String,
    val fallbackUploadUrl: String? = null
)

data class CallEventDto(
    val deviceId: String = "ANDROID_DEVICE",
    val idempotencyKey: String,
    val phoneNumber: String,
    val leadName: String? = null,
    val direction: String,
    val status: String,
    val startTime: String,
    val endTime: String,
    val durationSeconds: Int,
    val simSlot: Int,
    val isPrivate: Boolean,
    val disposition: String,
    val channel: String = "CELLULAR",
    val agentName: String? = null,
    val counselorEmail: String? = null,
    val hasRecording: Boolean = false,
    val fileSizeBytes: Long? = null,
    val mimeType: String? = null
)

data class BatchSyncResponse(
    val syncedCount: Int,
    val duplicateCount: Int,
    val syncedIds: List<String>,
    val duplicates: List<String>,
    val uploadUrls: List<UploadUrlInfo>? = null
)

data class DeviceRegisterRequest(
    val deviceId: String,
    val deviceModel: String,
    val androidVersion: String,
    val appVersion: String,
    val batteryOptimizationDisabled: Boolean,
    val safDirectoryAuthorized: Boolean,
    val agentName: String? = null,
    val counselorEmail: String? = null
)

data class UploadInitiateRequest(
    val callId: String,
    val fileSizeBytes: Long,
    val mimeType: String,
    val checksumSha256: String,
    val durationSeconds: Int,
    val deviceId: String? = null,
    val counselorEmail: String? = null
)

data class UploadInitiateResponse(
    val recordingId: String,
    val s3Key: String,
    val presignedPutUrl: String,
    val fallbackUploadUrl: String? = null
)

data class UploadCompleteRequest(
    val callId: String
)

data class ValidateSessionRequest(val email: String)
data class ValidateSessionResponse(val valid: Boolean, val message: String? = null)

data class ForgotPasswordRequest(val email: String)
data class ResetPasswordRequest(val email: String, val otp: String, val newPassword: String)
data class ChangePasswordRequest(val currentPassword: String, val newPassword: String)
data class AuthMessageResponse(val success: Boolean = false, val message: String? = null)
data class ActivityLogRequest(
    val userEmail: String,
    val userName: String? = null,
    val action: String,
    val actionCategory: String,
    val description: String,
    val path: String = "/mobile",
    val device: String? = null,
    val details: Map<String, Any>? = null
)

data class AppUpdateCheckResponse(
    val updateAvailable: Boolean = false,
    val latestVersionName: String? = null,
    val latestVersionCode: Int? = null,
    val isForced: Boolean = false,
    val downloadUrl: String? = null,
    val fileSizeBytes: Long = 0L,
    val releaseNotes: String? = null
)

interface RecordHubApi {
    @POST("auth/login")
    suspend fun login(@Body request: LoginRequest): Response<LoginResponse>

    @POST("auth/forgot-password")
    suspend fun forgotPassword(@Body request: ForgotPasswordRequest): Response<AuthMessageResponse>

    @POST("auth/reset-password")
    suspend fun resetPassword(@Body request: ResetPasswordRequest): Response<AuthMessageResponse>

    @POST("auth/change-password")
    suspend fun changePassword(
        @Header("Authorization") token: String,
        @Body request: ChangePasswordRequest
    ): Response<AuthMessageResponse>

    @POST("auth/validate")
    suspend fun validateSession(
        @Header("Authorization") token: String,
        @Body request: ValidateSessionRequest
    ): Response<ValidateSessionResponse>

    @POST("devices/register")
    suspend fun registerDevice(
        @Header("Authorization") token: String,
        @Body request: DeviceRegisterRequest
    ): Response<Any>

    @POST("calls/batch-sync")
    suspend fun batchSyncCalls(
        @Header("Authorization") token: String,
        @Body request: BatchSyncRequest
    ): Response<BatchSyncResponse>

    @POST("recordings/upload-initiate")
    suspend fun initiateUpload(
        @Header("Authorization") token: String,
        @Body request: UploadInitiateRequest
    ): Response<UploadInitiateResponse>

    @POST("recordings/{id}/upload-complete")
    suspend fun completeUpload(
        @Header("Authorization") token: String,
        @Path("id") recordingId: String,
        @Body request: UploadCompleteRequest
    ): Response<Any>

    @POST("activity")
    suspend fun logActivity(
        @Header("Authorization") token: String,
        @Body request: ActivityLogRequest
    ): Response<Map<String, Any>>

    @GET("app/check-update")
    suspend fun checkAppUpdate(
        @Query("versionCode") versionCode: Int,
        @Query("appVersion") appVersion: String? = null,
        @Query("deviceId") deviceId: String? = null,
        @Query("email") email: String? = null,
        @Query("deviceModel") deviceModel: String? = null,
        @Query("androidVersion") androidVersion: String? = null,
        @Query("agentName") agentName: String? = null
    ): Response<AppUpdateCheckResponse>
}
