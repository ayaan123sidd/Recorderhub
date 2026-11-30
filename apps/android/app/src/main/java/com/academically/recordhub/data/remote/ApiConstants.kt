package com.academically.recordhub.data.remote

import com.academically.recordhub.BuildConfig

object ApiConstants {
    /**
     * Primary Backend Server API Base URL (configured per buildType via BuildConfig).
     */
    const val DEFAULT_BASE_URL: String = BuildConfig.API_BASE_URL

    /**
     * Web Dashboard URL (configured per buildType via BuildConfig).
     */
    const val DASHBOARD_URL: String = BuildConfig.DASHBOARD_URL
}