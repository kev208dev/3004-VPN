# Flutter engine & generated plugin registrant
-keep class io.flutter.app.** { *; }
-keep class io.flutter.plugin.** { *; }
-keep class io.flutter.util.** { *; }
-keep class io.flutter.view.** { *; }
-keep class io.flutter.** { *; }
-keep class io.flutter.plugins.** { *; }
-dontwarn io.flutter.embedding.**

# WireGuard Android tunnel & JNI bridge (wireguard_flutter)
-keep class com.wireguard.** { *; }
-keep class billion.group.wireguard_flutter.** { *; }
-dontwarn com.wireguard.**
-dontwarn billion.group.wireguard_flutter.**

# flutter_secure_storage & Google Tink / Jetpack Security
-keep class com.it_nomads.fluttersecurestorage.** { *; }
-keep class com.google.crypto.tink.** { *; }
-dontwarn com.google.crypto.tink.**
-dontwarn javax.annotation.**
