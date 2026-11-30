# วิธีเอา DOGSKIN Voice ขึ้น GitHub และ build แอปทั้งหมด (ไม่ต้องเขียนโค้ด)

GitHub จะ build แอป Android, Windows, iOS, macOS, Linux, เซิร์ฟเวอร์เสียง และแอดออนให้อัตโนมัติ
**ไม่ต้องลงโปรแกรมเขียนโค้ดอะไรในเครื่องเลย** ถ้า repo เป็น public ก็ไม่เสียเงินด้วย

---

## 1. สมัคร GitHub และลง GitHub Desktop

1. สมัครบัญชีที่ https://github.com (ฟรี)
2. โหลด **GitHub Desktop** ที่ https://desktop.github.com แล้วล็อกอินด้วยบัญชีเดียวกัน

## 2. เอาโปรเจกต์ขึ้น GitHub

1. แตกไฟล์ `DOGSKIN-Voice-source.zip` จะได้โฟลเดอร์ `DOGSKIN-Voice`
2. ใน GitHub Desktop กด **File → Add local repository…** แล้วเลือกโฟลเดอร์ `DOGSKIN-Voice`
3. กด **Publish repository**
   - Name: `DOGSKIN-Voice`
   - **เอาติ๊ก "Keep this code private" ออก** เพราะ repo ต้องเป็น public ด้วยสองเหตุผล
     คือสัญญา GPL-3.0 กำหนดให้เปิดซอร์สโค้ด และ GitHub Actions ฟรีไม่จำกัดสำหรับ repo public
4. รอสักพักจนอัปโหลดเสร็จ

## 3. ใส่กุญแจเซ็นแอป Android (ทำครั้งเดียว)

ถ้าไม่ใส่ แอปก็ยัง build ได้ แต่ทุกครั้งที่ออกเวอร์ชันใหม่ ผู้เล่นต้องลบแอปเก่าออกก่อนถึงจะติดตั้งตัวใหม่ได้

1. เปิดหน้า repo บนเว็บ GitHub → **Settings → Secrets and variables → Actions**
2. กด **New repository secret** แล้วเพิ่มทีละตัว ให้ครบ 3 ตัวตามไฟล์ `DOGSKIN-ANDROID-SECRETS.txt`
   - `ALIAS`
   - `KEYSTORE_PASSWORD`
   - `ANDROID_KEYSTORE` (ข้อความยาวมาก ต้องคัดลอกให้ครบทั้งหมด)
3. เก็บไฟล์ `dogskin-android.keystore` และ `DOGSKIN-ANDROID-SECRETS.txt` ไว้ในที่ปลอดภัย
   **ห้ามอัปโหลดขึ้น GitHub และห้ามส่งให้ใคร** ถ้าไฟล์นี้หาย จะอัปเดตแอปทับเวอร์ชันเดิมไม่ได้อีก

## 4. สั่ง build

1. ที่หน้า repo กดแท็บ **Actions** ถ้ามีปุ่ม "I understand my workflows, go ahead and enable them" ให้กดก่อน
2. เลือก **DOGSKIN Build** ทางซ้าย → กด **Run workflow**
   - ช่อง version ใส่เลขเวอร์ชัน เช่น `v1.0.0` ระบบจะออกเป็น release จริง
   - ถ้าเว้นว่างไว้ จะได้เป็นตัวทดสอบชื่อ nightly
3. รอประมาณ 20–40 นาที (iOS กับ macOS ใช้เวลานานสุด)
4. เสร็จแล้วไปที่ **Releases** (แถบขวาของหน้า repo) จะเจอไฟล์ทั้งหมด

| ไฟล์ | ใครใช้ |
|---|---|
| `DOGSKIN-Voice-Android.apk` | ผู้เล่น Android |
| `DOGSKIN-Voice-Windows-x64.zip` | ผู้เล่น Windows |
| `DOGSKIN-Voice-iOS-unsigned.ipa` | ผู้เล่น iPhone/iPad (ดูข้อ 6) |
| `DOGSKIN-Voice-macOS.dmg` / `DOGSKIN-Voice-Linux-x64.tar.gz` | ผู้เล่น Mac / Linux |
| `DOGSKIN-Server-Linux-x64.zip` | เจ้าของเซิร์ฟเวอร์ (VPS) |
| `DOGSKIN-BDS-Kit.zip` | เจ้าของเซิร์ฟเวอร์ (แตกทับโฟลเดอร์ BDS) |
| `DOGSKIN-Voice-Server.mcaddon` / `DOGSKIN-Voice-World.mcaddon` | แอดออนแบบไฟล์เดียว |

ลิงก์ดาวน์โหลดแบบนี้จะชี้ไปที่ไฟล์เวอร์ชันล่าสุดเสมอ ใช้แปะในเว็บหรือ Discord ได้เลย
```
https://github.com/ชื่อคุณ/DOGSKIN-Voice/releases/latest/download/DOGSKIN-Voice-Android.apk
```

## 5. เปิดเว็บ DOGSKIN (ฟรี ด้วย GitHub Pages)

1. ที่ repo ไป **Settings → Pages**
2. ตรง Source เลือก **Deploy from a branch** → Branch: `master` → Folder: `/docs` → กด Save
3. รอ 1–2 นาที เว็บจะอยู่ที่ `https://ชื่อคุณ.github.io/DOGSKIN-Voice/`
   ปุ่มดาวน์โหลดในเว็บจะลิงก์ไปที่ Releases ของ repo คุณให้อัตโนมัติ
4. หน้าสร้างลิงก์เข้าห้องเสียงอยู่ที่ `https://ชื่อคุณ.github.io/DOGSKIN-Voice/join.html`
   ใส่ IP กับพอร์ตของเซิร์ฟเวอร์เสียง แล้วจะได้ลิงก์แบบ `.../join.html#play.example.com:9050/DOGSKIN%20SMP` พร้อม QR
   ผู้เล่นกดลิงก์นี้แล้วแอปจะเปิดและเชื่อมต่อให้เอง

## 6. เรื่อง iPhone (iOS)

Apple ไม่ให้ติดตั้งแอปนอก App Store ได้ง่าย ๆ เลยมี 2 ทาง
- **ฟรี:** ผู้เล่นติดตั้งไฟล์ `.ipa` ผ่าน **Sideloadly** หรือ **AltStore** ด้วย Apple ID ของตัวเอง
  แต่ต้องติดตั้งใหม่ทุก 7 วัน
- **ถาวร:** สมัคร Apple Developer Program (ประมาณ 99 USD ต่อปี) แล้วส่งขึ้น TestFlight หรือ App Store

## 7. อัปเดตเมื่อ VoiceCraft ออกเวอร์ชันใหม่

ดูหัวข้อ "อัปเดตตาม VoiceCraft ต้นฉบับ" ใน `README.md`
ข้อสำคัญคือ **แอปกับเซิร์ฟเวอร์ต้องมาจาก release เดียวกันเสมอ** ถ้าเวอร์ชันไม่ตรงกันจะเชื่อมต่อไม่ได้
