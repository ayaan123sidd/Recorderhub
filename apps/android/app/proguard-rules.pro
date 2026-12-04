# Keep API request/response models intact so Gson can map JSON field names.
-keep class com.academically.recordhub.data.remote.** { *; }

# Room entities
-keep class com.academically.recordhub.data.local.** { *; }

# Keep all model classes used for serialization
-keepclassmembers class * {
    @com.google.gson.annotations.SerializedName <fields>;
}

# Prevent crashes from missing classes
-dontwarn javax.**
-dontwarn java.lang.management.**

# Gson
-keepattributes Signature, *Annotation*, EnclosingMethod, InnerClasses, SourceFile, LineNumberTable
-keepclassmembers class * {
    @com.google.gson.annotations.SerializedName <fields>;
}

# WorkManager Workers
-keep class * extends androidx.work.CoroutineWorker { <init>(...); }
-keep class * extends androidx.work.Worker { <init>(...); }
-keep class * extends com.google.gson.TypeAdapter
-keep class * implements com.google.gson.TypeAdapterFactory
-keep class * implements com.google.gson.JsonSerializer
-keep class * implements com.google.gson.JsonDeserializer
-keep class com.google.gson.reflect.TypeToken { *; }
-keep class * extends com.google.gson.reflect.TypeToken

# Retrofit & Kotlin Coroutines (R8 Full Mode)
-keepattributes Signature, InnerClasses, EnclosingMethod
-keepattributes RuntimeVisibleAnnotations, RuntimeVisibleParameterAnnotations, RuntimeInvisibleAnnotations, RuntimeInvisibleParameterAnnotations
-keep class kotlin.coroutines.Continuation { *; }
-keep class retrofit2.Response { *; }
-keep class retrofit2.Call { *; }
-keep interface com.academically.recordhub.data.remote.RecordHubApi { *; }
-keepclassmembers,allowshrinking,allowobfuscation interface * {
    @retrofit2.http.* <methods>;
}
-if interface * { @retrofit2.http.* <methods>; }
-keep,allowobfuscation interface <1>
-dontwarn kotlin.Unit
-dontwarn retrofit2.KotlinExtensions
-dontwarn retrofit2.KotlinExtensions$*
-dontwarn org.codehaus.mojo.animal_sniffer.IgnoreJRERequirement
-dontwarn retrofit2.**
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**
