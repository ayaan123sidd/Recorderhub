package com.academically.recordhub.utils

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.ContactsContract
import androidx.core.content.ContextCompat

object PhoneUtils {

    val NON_DIGITS_REGEX = Regex("\\D")

    private val PLACEHOLDERS = setOf(
        "unknown", "unknown contact", "whatsapp contact", "incoming call", "contact"
    )

    fun isPhoneNumberLike(rawInput: String?): Boolean {
        val cleaned = (rawInput ?: "")
            .trim()
            .removePrefix("tel:")
            .replace(Regex("@(?:c\\.us|s\\.whatsapp\\.net|lid|g\\.us)$", RegexOption.IGNORE_CASE), "")
            .trim()
        if (cleaned.isBlank() || PLACEHOLDERS.contains(cleaned.lowercase())) return false
        if (cleaned.any { it.isLetter() }) return false
        val digits = NON_DIGITS_REGEX.replace(cleaned, "")
        return digits.length in 7..15
    }

    fun lookupContactNameByPhone(context: Context, phoneNumber: String?): String? {
        if (!isPhoneNumberLike(phoneNumber)) return null
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            return null
        }
        return try {
            val uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(phoneNumber!!.trim()))
            context.contentResolver.query(
                uri,
                arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME),
                null,
                null,
                null
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    cursor.getString(0)?.trim()?.takeIf { it.isNotBlank() && !isPhoneNumberLike(it) }
                } else null
            }
        } catch (_: Exception) {
            null
        }
    }

    fun lookupPhoneByContactName(context: Context, contactName: String?): String? {
        val name = (contactName ?: "").trim()
        if (name.isBlank() || PLACEHOLDERS.contains(name.lowercase()) || isPhoneNumberLike(name)) return null
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            return null
        }
        return try {
            context.contentResolver.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                arrayOf(ContactsContract.CommonDataKinds.Phone.NUMBER),
                "LOWER(${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME}) = ?",
                arrayOf(name.lowercase()),
                null
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val rawNum = cursor.getString(0)?.trim()
                    if (isPhoneNumberLike(rawNum)) formatInternationalNumber(rawNum!!, "") else null
                } else null
            }
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Formats any domestic or international phone number, preserving the true country code:
     * - Pakistan (+92): "+92 313 2323522"
     * - India (+91): "+91 98765 43210"
     * - USA/Canada (+1): "+1 212 555 1234"
     * - UK (+44): "+44 7911 123456"
     * - UAE (+971): "+971 50 1234567"
     * - Saudi (+966): "+966 50 1234567"
     * - Australia (+61): "+61 412 345678"
     */
    fun formatInternationalNumber(rawInput: String, fallbackName: String = ""): String {
        val trimmed = rawInput.trim()
        if (trimmed.isBlank()) {
            return fallbackName.ifBlank { "Unknown Contact" }
        }

        // If input has letters and is clearly a contact name, return it
        val lettersCount = trimmed.count { it.isLetter() }
        if (lettersCount >= 3 && !trimmed.startsWith("+")) {
            return trimmed
        }

        // 1. If it explicitly starts with '+', preserve exact international prefix
        if (trimmed.startsWith("+")) {
            val digits = NON_DIGITS_REGEX.replace(trimmed, "")
            return when {
                digits.startsWith("92") && digits.length == 12 -> {
                    "+92 ${digits.substring(2, 5)} ${digits.substring(5)}"
                }
                digits.startsWith("91") && digits.length == 12 -> {
                    "+91 ${digits.substring(2, 7)} ${digits.substring(7)}"
                }
                digits.startsWith("1") && digits.length == 11 -> {
                    "+1 ${digits.substring(1, 4)} ${digits.substring(4, 7)} ${digits.substring(7)}"
                }
                digits.startsWith("44") && digits.length >= 12 -> {
                    "+44 ${digits.substring(2, 6)} ${digits.substring(6)}"
                }
                digits.startsWith("971") && digits.length >= 11 -> {
                    "+971 ${digits.substring(3, 5)} ${digits.substring(5)}"
                }
                digits.startsWith("966") && digits.length >= 11 -> {
                    "+966 ${digits.substring(3, 5)} ${digits.substring(5)}"
                }
                digits.startsWith("61") && digits.length >= 11 -> {
                    "+61 ${digits.substring(2, 5)} ${digits.substring(5)}"
                }
                else -> "+$digits"
            }
        }

        val digitsOnly = NON_DIGITS_REGEX.replace(trimmed, "")

        // 2. Unprefixed numbers with recognized international prefixes
        return when {
            digitsOnly.startsWith("92") && digitsOnly.length == 12 -> {
                "+92 ${digitsOnly.substring(2, 5)} ${digitsOnly.substring(5)}"
            }
            digitsOnly.startsWith("91") && digitsOnly.length == 12 -> {
                "+91 ${digitsOnly.substring(2, 7)} ${digitsOnly.substring(7)}"
            }
            digitsOnly.startsWith("1") && digitsOnly.length == 11 -> {
                "+1 ${digitsOnly.substring(1, 4)} ${digitsOnly.substring(4, 7)} ${digitsOnly.substring(7)}"
            }
            digitsOnly.startsWith("0") && digitsOnly.length == 11 -> {
                // Domestic trunk prefix (e.g. 09876543210 -> +91 98765 43210)
                val c10 = digitsOnly.substring(1)
                "+91 ${c10.substring(0, 5)} ${c10.substring(5)}"
            }
            digitsOnly.length == 10 -> {
                // Standard 10-digit Indian domestic number
                "+91 ${digitsOnly.substring(0, 5)} ${digitsOnly.substring(5)}"
            }
            digitsOnly.length > 10 -> {
                "+$digitsOnly"
            }
            else -> fallbackName.ifBlank { trimmed }
        }
    }
}
