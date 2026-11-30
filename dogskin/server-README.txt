=====================================================================
  DOGSKIN Voice — คู่มือเจ้าของเซิร์ฟเวอร์ (Minecraft Bedrock)
  Based on VoiceCraft (GPL-3.0) — https://github.com/AvionBlock/VoiceCraft
=====================================================================

ระบบมี 3 ส่วนที่ทำงานร่วมกัน
  1) DOGSKIN Server  = เซิร์ฟเวอร์เสียง (ไฟล์ dogskin-server ในโฟลเดอร์นี้)
  2) DOGSKIN Addon   = แอดออนบน Bedrock Dedicated Server (ส่งตำแหน่งผู้เล่นให้เซิร์ฟเวอร์เสียง)
  3) DOGSKIN Voice   = แอปของผู้เล่น (Android / Windows / iOS / macOS) ใช้ไมค์และเล่นเสียง

ต้องใช้ Bedrock Dedicated Server (BDS) บน VPS หรือเครื่องที่เปิดเซิร์ฟเอง
(ใช้กับ Realms ไม่ได้ เพราะ Realms ไม่อนุญาตโมดูล @minecraft/server-net)

---------------------------------------------------------------------
ขั้นที่ 1 — เปิดเซิร์ฟเวอร์เสียง
---------------------------------------------------------------------
Linux / VPS:
    chmod +x dogskin-server
    ./dogskin-server --language th-TH --server-key ใส่รหัสลับของคุณ

Windows:
    ดับเบิลคลิก dogskin-server.exe  (หรือรันใน cmd พร้อม --server-key แบบเดียวกัน)

* --server-key คือ "Login Key" ที่แอดออนใช้ยืนยันตัวกับเซิร์ฟเวอร์เสียง
  ตั้งเป็นอะไรก็ได้ที่เดายาก ๆ และอย่าบอกใคร
  ถ้าไม่ใส่ ระบบจะสุ่มให้ ดูได้ในไฟล์ config/ServerProperties.json → McHttpConfig → LoginToken

พอร์ตที่ใช้ (ค่าเริ่มต้น):
    9050 / UDP  = เสียงของผู้เล่น  ← ต้องเปิด firewall ให้คนนอกเข้าได้
    9050 / TCP  = ช่องที่แอดออนคุยกับเซิร์ฟเวอร์เสียง (ฟังแค่ 127.0.0.1 ไม่ต้องเปิดออกนอกเครื่อง)

เปิดพอร์ตบน VPS (Ubuntu):
    sudo ufw allow 9050/udp
ถ้าใช้ผู้ให้บริการที่มี firewall บนเว็บ (เช่น Security Group / Firewall rules) ให้เปิด UDP 9050 ที่นั่นด้วย

ให้รันค้างไว้ตลอด (Linux) แนะนำใช้ screen หรือ tmux:
    screen -S dogskin ./dogskin-server --language th-TH --server-key รหัสลับ

ตั้งค่าเพิ่มเติมได้ใน config/ServerProperties.json เช่น
    VoiceCraftConfig.Port          = พอร์ตเสียง (UDP)
    VoiceCraftConfig.MaxClients    = จำนวนผู้เล่นสูงสุด
    VoiceCraftConfig.Motd          = ข้อความที่ผู้เล่นเห็นในแอป
    DefaultAudioEffectsConfig      = ระยะเสียง (ค่าเริ่มต้น MaxRange 30 บล็อก)
    TelemetryEnabled               = false (DOGSKIN ปิดไว้เป็นค่าเริ่มต้น)

---------------------------------------------------------------------
ขั้นที่ 2 — ติดตั้งแอดออนบน BDS
---------------------------------------------------------------------
ง่ายสุด: ใช้ DOGSKIN-BDS-Kit.zip แตกไฟล์ทับโฟลเดอร์ BDS ได้เลย แล้วทำตามนี้

  2.1 behavior_packs/  และ resource_packs/  → แพ็ก DOGSKIN จะถูกวางให้แล้ว
  2.2 เปลี่ยนชื่อโฟลเดอร์ worlds/YOUR_WORLD ให้ตรงกับ level-name ใน server.properties
      (ข้างในมี world_behavior_packs.json และ world_resource_packs.json
       ถ้าโลกของคุณมีไฟล์นี้อยู่แล้ว ให้เอารายการของ DOGSKIN ไปรวมแทนการเขียนทับ)
  2.3 config/default/permissions.json ต้องมี "@minecraft/server-net"
      (ไฟล์ใน Kit ใส่ให้แล้ว)
  2.4 โลกต้องเปิด Experiments → "Beta APIs"
      วิธีง่าย: เปิดโลกนั้นในเกมบนเครื่องตัวเอง → Edit World → Experiments → เปิด Beta APIs
      แล้วอัปโหลดโฟลเดอร์โลกขึ้น BDS (หรือถ้าใช้ Endstone / panel ที่มีปุ่มเปิด experiments ก็ใช้ได้)
  2.5 server.properties แนะนำให้ตั้ง  texturepacks-required=true
      (ให้ผู้เล่นโหลด resource pack อัตโนมัติ ไอคอนไมค์บนหัวและข้อความภาษาไทยจะได้แสดง)
  2.6 รีสตาร์ต BDS

---------------------------------------------------------------------
ขั้นที่ 3 — เชื่อมเกมกับเซิร์ฟเวอร์เสียง (ทำครั้งเดียว)
---------------------------------------------------------------------
เข้าเกมด้วยบัญชีที่เป็น OP แล้วพิมพ์
    /vcconnect "http://127.0.0.1:9050" "รหัสลับของคุณ"
ถ้าขึ้น "เชื่อมต่อสำเร็จ!" แปลว่าใช้ได้

ให้เชื่อมเองทุกครั้งที่รีสตาร์ต:
    /vcsettings → Auto Connect → ใส่ IP 127.0.0.1, Port 9050, Login Key
    → เปิด Connect On Startup และ Auto Reconnect

(ถ้าเซิร์ฟเวอร์เสียงอยู่คนละเครื่องกับ BDS ให้ใช้ IP ของเครื่องนั้น และแก้
 McHttpConfig.Hostname ใน ServerProperties.json เป็น http://0.0.0.0:9050/ แล้วเปิด TCP 9050 เฉพาะให้เครื่อง BDS)

---------------------------------------------------------------------
ขั้นที่ 4 — ผู้เล่นเข้าใช้งาน
---------------------------------------------------------------------
  1. ติดตั้งแอป DOGSKIN Voice
  2. กด + เพิ่มเซิร์ฟเวอร์ → ใส่ IP ของ VPS และพอร์ต 9050 → Connect
  3. แอปจะขึ้นรหัส 5 ตัว เช่น  พิมพ์ในเกม: /vcbind aB3xZ
  4. เข้าเกมแล้วพิมพ์  /vcbind aB3xZ  → ได้ยินเสียงคนรอบตัวทันที

ง่ายกว่านั้น: ลิงก์เข้าห้องเสียง (ไม่ต้องพิมพ์คำสั่ง)
  - เปิด https://ชื่อคุณ.github.io/DOGSKIN-Voice/join.html แล้วใส่ IP/พอร์ต จะได้ลิงก์แบบ
      .../join.html#play.example.com:9050/DOGSKIN%20SMP
  - ผู้เล่นกดลิงก์ ใส่ชื่อ Xbox → แอปเปิดและเชื่อมต่อเอง → ในเกมเด้งหน้าต่างให้กด "ยืนยัน" ครั้งแรกครั้งเดียว
  - ย้ายเซิร์ฟ = แจกลิงก์ใหม่ ผู้เล่นกดลิงก์ใหม่ แอปจะออกจากห้องเก่าแล้วเข้าห้องใหม่ให้เอง

คำสั่งแอดมินในเกม:  /vcsettings  (ปรับระยะเสียง, เอฟเฟกต์ถ้ำ/ใต้น้ำ, mute/kick ผู้เล่น)

---------------------------------------------------------------------
แก้ปัญหาที่เจอบ่อย
---------------------------------------------------------------------
- แอปเชื่อมต่อไม่ได้           → ยังไม่ได้เปิด UDP 9050 ที่ firewall / ผู้ให้บริการ VPS
- /vcconnect ไม่มีคำสั่งนี้     → แอดออนไม่โหลด: เช็ก Beta APIs, permissions.json, world_behavior_packs.json
- Invalid Login Token           → รหัสใน /vcconnect ไม่ตรงกับ --server-key
- เวอร์ชันไม่ตรงกัน            → แอปกับเซิร์ฟเวอร์ต้องมาจาก release เดียวกัน
- พูดได้แต่ไม่มีใครได้ยิน      → ยังไม่ได้ /vcbind หรืออยู่ห่างกันเกิน 30 บล็อก

---------------------------------------------------------------------
License
---------------------------------------------------------------------
DOGSKIN Voice is a modified version of VoiceCraft by SineVector241, Miniontoby and
contributors, licensed under the GNU GPL v3.0 (see LICENSE.md). If you distribute it,
you must also offer the source code of your version.
