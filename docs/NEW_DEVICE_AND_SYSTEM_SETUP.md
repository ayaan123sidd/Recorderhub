# RecordHub — New Phone Download, Setup & Permissions Guide (SOP)

Use this step-by-step guide whenever you need to download **RecordHub** onto a counselor's new Android phone and make it **100% ready to record and sync calls**.

---

## 1. Before You Touch the Phone (Requirements Checklist)

Make sure you have these ready:
1. **Android Phone**: Android **8.0 or higher** (Android 12/13/14/15 supported) with active SIM card(s) and internet (Wi-Fi or Mobile Data).
2. **Call Recording Enabled on Phone**: Either the phone's built-in Phone/Dialer supports call recording (Xiaomi/Redmi/POCO, Samsung, OnePlus, Oppo, Realme, Vivo/iQOO, etc.) OR a recording app like **Cube ACR / CallBox / Truecaller** is installed.
3. **Counselor Login Created**: An Admin has already created the counselor's email & password in the **RecordHub Web Dashboard -> Users**.
4. **RecordHub APK File / Link**: Share the `RecordHub-*.apk` file or download link to the phone (via WhatsApp, Google Drive, browser link, or USB).

---

## 2. Step 1 — Download & Install RecordHub APK

1. Open the APK link or tap the received **`RecordHub-*.apk`** file on the new phone.
2. Android will ask: *"For your security, your phone is not currently allowed to install unknown apps from this source."*
   * Tap **Settings** -> toggle **Allow from this source** **ON** -> go back -> tap **Install**.
3. Wait for installation to finish (do **not** ignore Google Play Protect if asked — tap **Install anyway** if Play Protect shows an unknown-app prompt).

---

## 3. Step 2 — Unlock "Restricted Settings" (Important for Android 13 / 14 / 15+)

On newer Android phones, sideloaded APKs are blocked from turning ON **Notification Access** until you allow restricted settings once:

1. Do **not** skip this if the phone is Android 13 or newer:
   * Open phone **Settings -> Apps -> See all apps -> RecordHub**.
   * Tap the **⋮ (3 dots)** in the top-right corner.
   * Tap **Allow restricted settings** -> confirm with fingerprint / screen PIN.
*(If you don't see the 3 dots right now, proceed to Step 4 — the option appears automatically as soon as Android blocks Notification Access once.)*

---

## 4. Step 3 — Open App & Sign In

1. Open **RecordHub**.
2. Keep the **Call Tracking Policy** checkbox ticked (`I acknowledge the call tracking policy and consent to logging`).
3. Enter the counselor's **Work Email** and **Password** and tap **Sign In**.

---

## 5. Step 4 — Allow All App Permissions (Step-by-Step Popups)

After login, RecordHub opens the **Permissions Setup** wizard (`Step 1 of 3` -> `Step 2 of 3` -> `Step 3 of 3`). Tap the primary button on each screen and tap **Allow** on every Android popup:

1. **Step 1 of 3 (`Allow call log access`)**
   * Tap **Allow** when asked: *"Allow RecordHub to access your call logs?"* -> tracks incoming, outgoing, missed calls, duration, and SIM 1 / SIM 2.
   * Tap **Allow** when asked: *"Allow RecordHub to make and manage phone calls?"* -> detects live call start/end immediately.
2. **Step 2 of 3 (`Allow contacts access`)**
   * Tap **Allow** when asked: *"Allow RecordHub to access your contacts?"* -> shows real client names beside numbers for SIM and WhatsApp calls.
3. **Step 3 of 3 (`Grant & open RecordHub`)**
   * Tap **Allow** for **Music and audio** (or **Files and media / Storage** on Android 12 & below) -> lets RecordHub read dialer recording files to upload.
   * Tap **Allow** for **Notifications** (Android 13+) -> keeps the RecordHub call tracker running continuously without OS interruption.

---

## 6. Step 5 — Battery Optimization Bypass (Run Always in Background)

Right after the popups, Android prompts:
> *"Let app always run in background?" / Ignore battery optimizations*

* Tap **Allow**.
* **Manual check**: **Phone Settings -> Apps -> RecordHub -> Battery -> select `Unrestricted`** (or `No restrictions` / `Don't optimize`).

---

## 7. Step 6 — Turn ON WhatsApp Call Observer (Notification Access)

To automatically detect and log WhatsApp calls made on the phone:

1. Android will open **Notification access** (or open **RecordHub -> Settings tab -> WhatsApp Call Observer**).
2. Find **RecordHub WhatsApp Call Observer** in the list and toggle it **ON** -> tap **Allow** on the warning popup.
   * *If toggle is greyed out ("Restricted setting")*: go to **Phone Settings -> Apps -> RecordHub -> ⋮ (top-right) -> Allow restricted settings**, then come back and toggle **RecordHub WhatsApp Call Observer** **ON**.
3. Go back into **RecordHub -> Settings tab** and confirm **WhatsApp Call Observer** shows green/active (`Active & connected`).

---

## 8. Step 7 — Turn ON Call Recording & Select Recording Folder

RecordHub uploads recordings saved by your phone's dialer. **Do both parts below:**

### Part A: Enable Auto Call Recording in Phone Dialer
1. Open the phone's **Phone (Dialer) app -> Settings (⋮) -> Call Recording**.
2. Turn **ON** automatic recording for **All calls** (both saved contacts and unknown numbers).
3. Make a **10-second test SIM call** right now and hang up so Android creates the recording folder.

### Part B: Link the Recording Folder in RecordHub
1. Open **RecordHub -> Settings tab -> Recording & Cloud Storage**.
2. Tap **Active Recording Folder (`Change`)**.
3. Browse to the folder where that phone saves its call recordings and tap **Use this folder -> Allow**:
   * **Xiaomi / Redmi / POCO**: `MIUI -> sound_recorder -> call_rec`
   * **Samsung**: `Recordings -> Call` (or `Call`)
   * **Vivo / iQOO / Oppo / Realme / OnePlus**: `Recordings -> Call` or `Music -> Recordings -> Call` or `Record -> Call`
   * **Stock Android / Google Dialer**: `Recordings -> Call` or `CallRecordings`
   * **3rd-Party Recorders** *(quick presets inside Settings)*:
     * **Cube ACR**: tap `Cube ACR` chip (`/Android/data/com.catalinagroup.callrecorder/files`)
     * **CallBox**: tap `CallBox` chip (`/CallBox/Audio`)
     * **Truecaller**: tap `Truecaller` chip (`/Truecaller/Voice`)
4. Make sure **Automatic S3 Upload** is **ON** (green/blue switch).

---

## 9. Step 8 — Phone Brand Autostart & Background Lock (Do Not Skip!)

Chinese/OEM Android phones kill background apps after 10–15 minutes unless you enable these once. Inside **RecordHub -> Settings tab**, tap **`<Brand> Autostart Protection`** and set:

* **Xiaomi / Redmi / POCO**:
  1. Turn **ON** `Autostart` / `Background autostart` for RecordHub.
  2. Battery saver = **No restrictions**.
  3. Open Recent Apps screen -> long-press RecordHub -> tap the **Lock 🔒 icon**.
* **Vivo / iQOO**:
  1. Turn **ON** `Autostart` for RecordHub.
  2. Battery -> allow **High background power consumption**.
  3. Lock RecordHub in Recent Apps.
* **Oppo / Realme**:
  1. App Info -> Battery usage -> turn **ON** **Allow background activity** & **Allow auto-launch**.
  2. Turn **OFF** App Quick Freeze / Freeze background apps.
  3. Lock RecordHub in Recent Apps.
* **OnePlus**:
  1. Battery optimization = **Don't optimize**.
  2. Enable **Auto-launch** and **Allow background activity**.
* **Samsung**:
  1. App Battery = **Unrestricted**.
  2. Device Care -> Battery -> Background usage limits -> **Never sleeping apps** -> add **RecordHub**.

---

## 10. Quick 1-Minute Verification Before Handing Over the Phone

Check all 4 items right before finishing setup:

1. **Place 1 test SIM call** (~10–15s, answered) -> open **RecordHub -> Calls** & **Uploads** tabs -> verify the call + audio recording appear and play on the Web Admin Panel (`/calls`).
2. **Place 1 test WhatsApp call** on the phone -> confirm it shows under `/calls` as `WhatsApp` with client name/number.
3. **Check Device Health tab** inside the Android app -> should show **HEALTHY**, **Unrestricted**, and **Media Storage Framework Authorized**.
4. **Restart the phone once** -> after boot, check the top notification bar to confirm **RecordHub** starts automatically in the background without opening it manually.

---

## Optional: Laptop / Desktop WhatsApp Web Extension Setup (`v1.0.8`)

If the counselor also calls clients from **WhatsApp Web** on a laptop/PC:
1. Open Chrome (`chrome://extensions`) or Edge (`edge://extensions`).
2. Turn **ON** **Developer mode** -> click **Load unpacked** -> select `extensions/whatsapp-web-tracker`.
3. Pin the **RecordHub** icon, confirm **`WhatsApp Web Tracker v1.0.8`**, enter Server URL + Counselor email/password, and click **Connect Extension**.
4. Refresh `https://web.whatsapp.com` once and make a test call to confirm `[ RecordHub Live ]` records audio and syncs phone number + recording to `/calls`.
