package com.academically.recordhub.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.Email
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.VerifiedUser
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import com.academically.recordhub.R
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.academically.recordhub.ui.components.ErrorStateView
import com.academically.recordhub.ui.components.RecordHubCard
import com.academically.recordhub.ui.components.RecordHubPrimaryButton
import com.academically.recordhub.ui.components.RecordHubTextField
import com.academically.recordhub.ui.theme.RecordHubThemeTokens
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun OnboardingScreen(onProceedToPermissions: () -> Unit) {
    val colors = RecordHubThemeTokens.colors

    var acceptedConsent by remember { mutableStateOf(true) }
    var showPolicyPage by remember { mutableStateOf(false) }
    var counselorEmail by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var isAuthenticating by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    var showForgotDialog by remember { mutableStateOf(false) }
    var forgotStep by remember { mutableStateOf(1) }
    var forgotEmail by remember { mutableStateOf("") }
    var forgotOtp by remember { mutableStateOf("") }
    var forgotNewPassword by remember { mutableStateOf("") }
    var forgotConfirmPassword by remember { mutableStateOf("") }
    var forgotLoading by remember { mutableStateOf(false) }
    var forgotError by remember { mutableStateOf<String?>(null) }
    var forgotInfo by remember { mutableStateOf<String?>(null) }

    val context = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    val scrollState = rememberScrollState()

    if (showPolicyPage) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(colors.background)
                .statusBarsPadding()
                .navigationBarsPadding()
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 8.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                IconButton(onClick = { showPolicyPage = false }) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                        contentDescription = "Back",
                        tint = colors.textPrimary
                    )
                }
                Spacer(modifier = Modifier.width(4.dp))
                Text(
                    text = "Call Tracking Policy",
                    style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                    color = colors.textPrimary
                )
            }

            Column(
                modifier = Modifier
                    .weight(1f)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                RecordHubCard {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Outlined.VerifiedUser,
                                contentDescription = null,
                                tint = colors.accent,
                                modifier = Modifier.size(20.dp)
                            )
                            Text(
                                text = "Academically Global — Call Logging & Recording Policy",
                                style = MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold),
                                color = colors.textPrimary
                            )
                        }
                        Text(
                            text = "1. Work Call Metadata: RecordHub logs incoming, outgoing, and missed SIM and WhatsApp call events (phone number, duration, timestamp, SIM slot) to your organization workspace.",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary
                        )
                        Text(
                            text = "2. Call Recordings: Audio files from your authorized SAF recording folder are uploaded securely to your organization's cloud storage for quality review and counselor coaching.",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary
                        )
                        Text(
                            text = "3. CRM & Security: Synced call records are matched with Pharmlly CRM leads and protected with role-based access and activity audit logging.",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary
                        )
                    }
                }

                Row(
                    verticalAlignment = Alignment.Top,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { acceptedConsent = !acceptedConsent }
                ) {
                    Checkbox(
                        checked = acceptedConsent,
                        onCheckedChange = { acceptedConsent = it },
                        colors = CheckboxDefaults.colors(
                            checkedColor = colors.secondaryAccent,
                            uncheckedColor = colors.textTertiary,
                            checkmarkColor = Color.White
                        )
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        text = "I acknowledge the call tracking policy and consent to logging.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.textPrimary,
                        modifier = Modifier.padding(top = 10.dp)
                    )
                }
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 16.dp)
            ) {
                RecordHubPrimaryButton(
                    text = if (acceptedConsent) "Acknowledge & Continue" else "Back to Sign In",
                    onClick = { showPolicyPage = false }
                )
            }
        }
        return
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.background)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(scrollState)
                .padding(horizontal = 16.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(20.dp)
        ) {
            // Centered RecoderHub Brand Logo (transparent, no white box)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Image(
                    painter = painterResource(id = R.drawable.recoderhub_logo),
                    contentDescription = "RecoderHub",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .width(220.dp)
                        .height(130.dp)
                )
                Text(
                    text = "Academically Global",
                    style = MaterialTheme.typography.labelMedium,
                    color = colors.textSecondary
                )
            }

            // Sign-In Card
            RecordHubCard {
                Column(
                    modifier = Modifier.padding(4.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp)
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = "Sign in",
                            style = MaterialTheme.typography.headlineMedium,
                            color = colors.textPrimary
                        )
                        
                    }

                    RecordHubTextField(
                        value = counselorEmail,
                        onValueChange = {
                            counselorEmail = it
                            errorMessage = null
                        },
                        label = "Work email",
                        placeholder = "counselor@academically.com",
                        leadingIcon = Icons.Outlined.Email,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email)
                    )

                    RecordHubTextField(
                        value = password,
                        onValueChange = {
                            password = it
                            errorMessage = null
                        },
                        label = "Password",
                        placeholder = "Enter your password",
                        leadingIcon = Icons.Outlined.Lock,
                        trailingIcon = {
                            IconButton(onClick = { showPassword = !showPassword }) {
                                Icon(
                                    imageVector = if (showPassword) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                                    contentDescription = if (showPassword) "Hide password" else "Show password",
                                    tint = colors.textSecondary,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        },
                        visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password)
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.End
                    ) {
                        TextButton(
                            onClick = {
                                forgotEmail = counselorEmail.trim()
                                forgotStep = 1
                                forgotOtp = ""
                                forgotNewPassword = ""
                                forgotConfirmPassword = ""
                                forgotError = null
                                forgotInfo = null
                                showForgotDialog = true
                            },
                            modifier = Modifier.heightIn(min = 48.dp)
                        ) {
                            Text(
                                text = "Forgot password?",
                                color = colors.accent,
                                style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold)
                            )
                        }
                    }

                    if (errorMessage != null) {
                        ErrorStateView(message = errorMessage!!)
                    }
                }
            }

            Row(
                verticalAlignment = Alignment.Top,
                modifier = Modifier.fillMaxWidth()
            ) {
                Checkbox(
                    checked = acceptedConsent,
                    onCheckedChange = { acceptedConsent = it },
                    colors = CheckboxDefaults.colors(
                        checkedColor = colors.secondaryAccent,
                        uncheckedColor = colors.textTertiary,
                        checkmarkColor = Color.White
                    )
                )
                Spacer(modifier = Modifier.width(4.dp))
                Column(modifier = Modifier.padding(top = 10.dp)) {
                    Text(
                        text = "I acknowledge the call tracking policy and consent to logging.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.textSecondary
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Text(
                        text = "Read Call Tracking Policy",
                        style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
                        color = colors.accent,
                        modifier = Modifier.clickable { showPolicyPage = true }
                    )
                }
            }
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 16.dp)
        ) {
            RecordHubPrimaryButton(
            text = if (isAuthenticating) "Signing in..." else "Sign in & bind device",
            enabled = acceptedConsent && counselorEmail.isNotEmpty() && password.isNotEmpty(),
            loading = isAuthenticating,
            onClick = {
                scope.launch(Dispatchers.IO) {
                    isAuthenticating = true
                    var authenticated = false
                    var lastErrorMsg = "Invalid username or password"

                    val targetUrl = com.academically.recordhub.data.remote.ApiConstants.DEFAULT_BASE_URL
                    try {
                        val retrofit = retrofit2.Retrofit.Builder()
                            .baseUrl(targetUrl)
                            .addConverterFactory(retrofit2.converter.gson.GsonConverterFactory.create())
                            .build()

                        val api = retrofit.create(com.academically.recordhub.data.remote.RecordHubApi::class.java)
                        val response = api.login(com.academically.recordhub.data.remote.LoginRequest(counselorEmail.trim(), password))

                        if (response.isSuccessful && response.body() != null) {
                            authenticated = true
                            val user = response.body()?.user
                            val counselorName = if (user != null && (!user.firstName.isNullOrBlank() || !user.lastName.isNullOrBlank())) {
                                "${user.firstName} ${user.lastName}".trim()
                            } else {
                                counselorEmail.trim().split("@")[0].replace(".", " ").replace("_", " ").split(" ")
                                    .joinToString(" ") { word -> word.replaceFirstChar { if (it.isLowerCase()) it.titlecase(java.util.Locale.US) else it.toString() } }
                            }
                            val prefs = context.getSharedPreferences("recordhub_prefs", android.content.Context.MODE_PRIVATE)
                            val now = System.currentTimeMillis()
                            var accountCreatedAtMs = now
                            if (!user?.createdAt.isNullOrBlank()) {
                                try {
                                    val cleanIso = user?.createdAt!!.replace("Z", "+00:00")
                                    val isoFormat = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", java.util.Locale.US)
                                    val parsed = isoFormat.parse(cleanIso.substring(0, Math.min(19, cleanIso.length)))
                                    if (parsed != null && parsed.time > 0L) {
                                        accountCreatedAtMs = parsed.time
                                    }
                                } catch (_: Exception) {}
                            }

                            val editor = prefs.edit()
                                .putBoolean("is_logged_in", true)
                                .putString("counselor_email", counselorEmail.trim())
                                .putString("counselor_name", counselorName)
                                .putString("access_token", response.body()?.accessToken ?: "")
                                .putLong("account_created_at", accountCreatedAtMs)
                            editor.apply()

                            try {
                                val token = response.body()?.accessToken ?: ""
                                val deviceLabel = "Android (${android.os.Build.MODEL})"
                                api.logActivity(
                                    "Bearer $token",
                                    com.academically.recordhub.data.remote.ActivityLogRequest(
                                        userEmail = counselorEmail.trim(),
                                        userName = counselorName,
                                        action = "MOBILE_LOGIN",
                                        actionCategory = "AUTH",
                                        description = "Logged in via Android app ($deviceLabel)",
                                        path = "/mobile/login",
                                        device = deviceLabel
                                    )
                                )
                            } catch (_: Exception) {}

                            try {
                                com.academically.recordhub.utils.AppUpdateManager.checkForUpdate(context)
                            } catch (_: Exception) {}
                        } else if (response.code() == 401 || response.code() == 400) {
                            lastErrorMsg = "Invalid email or password"
                        } else {
                            lastErrorMsg = "Server response error (${response.code()}). Please try again."
                        }
                    } catch (e: Exception) {
                        lastErrorMsg = "Cannot connect to server: ${e.localizedMessage ?: e.message}"
                    }

                    withContext(Dispatchers.Main) {
                        isAuthenticating = false
                        if (authenticated) {
                            onProceedToPermissions()
                        } else {
                            errorMessage = lastErrorMsg
                        }
                    }
                }
            }
        )
        }
    }

    if (showForgotDialog) {
        AlertDialog(
            onDismissRequest = { if (!forgotLoading) showForgotDialog = false },
            containerColor = colors.surface,
            shape = MaterialTheme.shapes.large,
            title = {
                Text(
                    text = if (forgotStep == 1) "Reset password" else "Enter verification code",
                    color = colors.textPrimary,
                    style = MaterialTheme.typography.titleMedium
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = if (forgotStep == 1)
                            "Enter your account email to receive a 6-digit reset code."
                        else
                            "Enter the 6-digit code sent to $forgotEmail and your new password.",
                        color = colors.textSecondary,
                        style = MaterialTheme.typography.bodySmall
                    )
                    if (forgotError != null) {
                        ErrorStateView(message = forgotError!!)
                    }
                    if (forgotInfo != null) {
                        Surface(
                            color = colors.successBg,
                            shape = MaterialTheme.shapes.small,
                            border = BorderStroke(1.dp, colors.successBorder),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = forgotInfo!!,
                                color = colors.successText,
                                style = MaterialTheme.typography.bodySmall,
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    }
                    if (forgotStep == 1) {
                        RecordHubTextField(
                            value = forgotEmail,
                            onValueChange = { forgotEmail = it; forgotError = null },
                            label = "Work email",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email)
                        )
                    } else {
                        RecordHubTextField(
                            value = forgotOtp,
                            onValueChange = { forgotOtp = it.take(6); forgotError = null },
                            label = "6-digit code",
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number)
                        )
                        RecordHubTextField(
                            value = forgotNewPassword,
                            onValueChange = { forgotNewPassword = it; forgotError = null },
                            label = "New password (min 6 chars)",
                            visualTransformation = PasswordVisualTransformation()
                        )
                        RecordHubTextField(
                            value = forgotConfirmPassword,
                            onValueChange = { forgotConfirmPassword = it; forgotError = null },
                            label = "Confirm new password",
                            visualTransformation = PasswordVisualTransformation()
                        )
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = !forgotLoading,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = colors.accent,
                        contentColor = Color.White
                    ),
                    shape = MaterialTheme.shapes.small,
                    modifier = Modifier.heightIn(min = 48.dp),
                    onClick = {
                        if (forgotStep == 1) {
                            val trimmedEmail = forgotEmail.trim()
                            if (trimmedEmail.isEmpty() || !android.util.Patterns.EMAIL_ADDRESS.matcher(trimmedEmail).matches()) {
                                forgotError = "Please enter a valid email address."
                                return@Button
                            }
                            scope.launch(Dispatchers.IO) {
                                forgotLoading = true
                                forgotError = null
                                forgotInfo = null
                                try {
                                    val retrofit = retrofit2.Retrofit.Builder()
                                        .baseUrl(com.academically.recordhub.data.remote.ApiConstants.DEFAULT_BASE_URL)
                                        .addConverterFactory(retrofit2.converter.gson.GsonConverterFactory.create())
                                        .build()
                                    val api = retrofit.create(com.academically.recordhub.data.remote.RecordHubApi::class.java)
                                    val resp = api.forgotPassword(com.academically.recordhub.data.remote.ForgotPasswordRequest(forgotEmail.trim()))
                                    withContext(Dispatchers.Main) {
                                        forgotLoading = false
                                        if (resp.isSuccessful) {
                                            forgotInfo = resp.body()?.message ?: "Reset code sent to your email."
                                            forgotStep = 2
                                        } else {
                                            val errJson = resp.errorBody()?.string() ?: ""
                                            forgotError = try {
                                                org.json.JSONObject(errJson).optString("message", "Could not send reset code.")
                                            } catch (_: Exception) {
                                                "Could not send reset code (${resp.code()})."
                                            }
                                        }
                                    }
                                } catch (e: Exception) {
                                    withContext(Dispatchers.Main) {
                                        forgotLoading = false
                                        forgotError = "Network error: ${e.localizedMessage ?: e.message}"
                                    }
                                }
                            }
                        } else {
                            val trimmedOtp = forgotOtp.trim()
                            if (trimmedOtp.length != 6 || !trimmedOtp.all { it.isDigit() }) {
                                forgotError = "Enter a valid 6-digit numeric code."
                                return@Button
                            }
                            if (forgotNewPassword.length < 6) {
                                forgotError = "New password must be at least 6 characters."
                                return@Button
                            }
                            if (forgotNewPassword != forgotConfirmPassword) {
                                forgotError = "Passwords do not match."
                                return@Button
                            }
                            scope.launch(Dispatchers.IO) {
                                forgotLoading = true
                                forgotError = null
                                try {
                                    val retrofit = retrofit2.Retrofit.Builder()
                                        .baseUrl(com.academically.recordhub.data.remote.ApiConstants.DEFAULT_BASE_URL)
                                        .addConverterFactory(retrofit2.converter.gson.GsonConverterFactory.create())
                                        .build()
                                    val api = retrofit.create(com.academically.recordhub.data.remote.RecordHubApi::class.java)
                                    val resp = api.resetPassword(
                                        com.academically.recordhub.data.remote.ResetPasswordRequest(
                                            email = forgotEmail.trim(),
                                            otp = forgotOtp.trim(),
                                            newPassword = forgotNewPassword
                                        )
                                    )
                                    withContext(Dispatchers.Main) {
                                        forgotLoading = false
                                        if (resp.isSuccessful) {
                                            showForgotDialog = false
                                            counselorEmail = forgotEmail.trim()
                                            password = ""
                                            errorMessage = null
                                            android.widget.Toast.makeText(
                                                context,
                                                "Password reset. Please sign in.",
                                                android.widget.Toast.LENGTH_LONG
                                            ).show()
                                        } else {
                                            val errJson = resp.errorBody()?.string() ?: ""
                                            forgotError = try {
                                                org.json.JSONObject(errJson).optString("message", "Invalid or expired code.")
                                            } catch (_: Exception) {
                                                "Reset failed (${resp.code()})."
                                            }
                                        }
                                    }
                                } catch (e: Exception) {
                                    withContext(Dispatchers.Main) {
                                        forgotLoading = false
                                        forgotError = "Network error: ${e.localizedMessage ?: e.message}"
                                    }
                                }
                            }
                        }
                    }
                ) {
                    Text(
                        text = if (forgotLoading) "Please wait..." else if (forgotStep == 1) "Send code" else "Reset password",
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 13.sp
                    )
                }
            },
            dismissButton = {
                TextButton(
                    enabled = !forgotLoading,
                    modifier = Modifier.heightIn(min = 48.dp),
                    onClick = {
                        if (forgotStep == 2) {
                            forgotStep = 1
                            forgotError = null
                        } else {
                            showForgotDialog = false
                        }
                    }
                ) {
                    Text(if (forgotStep == 2) "Back" else "Cancel", color = colors.textSecondary)
                }
            }
        )
    }
}
