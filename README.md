<p align="center">
  <img width="180" src="./dogskin/brand/dogskin-icon-rounded.png" alt="DOGSKIN Voice"/>
</p>

<h1 align="center">DOGSKIN Voice</h1>
<p align="center">ระบบคุยด้วยเสียงตามระยะ (Proximity Voice Chat) สำหรับ Minecraft Bedrock</p>

---

## ทำอะไรได้บ้าง

- **เสียงตามระยะ** ยิ่งใกล้ยิ่งดัง ห่างเกินระยะ (ค่าเริ่มต้น 4 บล็อก) ก็จะไม่ได้ยิน
- **เสียง 3D** รู้ว่าเสียงมาจากซ้ายหรือขวา
- **เอฟเฟกต์ตามสภาพแวดล้อม** มีเสียงก้องในถ้ำ เสียงอู้อี้ใต้น้ำ และแยกเสียงตามมิติ (Overworld / Nether / End)
- **ไอเทมไมค์ในเกม** ถือไมค์ = เปิดไมค์ ย่อตัวแล้วแตะเพื่อปรับวงไมค์ (พรีเซ็ต 4–64 บล็อก, ใส่เอง, ไมค์โลก) พร้อมวงกลมบนพื้นที่เลือกสีได้
- **HUD สถานะไมค์** รายชื่อคนที่กำลังพูดมุมบนซ้าย, ไอคอนท้ายชื่อผู้เล่นทุกคน, ลำโพงลอยบนหัว
- **กลุ่มเสียง** OP สร้างกลุ่มและดึงใครเข้าก็ได้ สมาชิกถือไมค์กลุ่มคุยกันได้ทั้งโลก
- **ไอคอนไมค์บนหัวผู้เล่น** บอกว่าใครกำลังพูด และใครยังไม่ได้ต่อแอป
- **คำสั่งแอดมิน** `/vcsettings` สำหรับ mute, deafen, kick, ปรับเอฟเฟกต์ และตั้งให้เชื่อมต่ออัตโนมัติ
- **แอปผู้เล่น** มีทั้ง Android, Windows, iOS, macOS และ Linux รองรับทั้ง Push-to-talk และพูดแล้วติดเอง พร้อมตัดเสียงรบกวน
- **ลิงก์เข้าเล่น** (`docs/play.html#...`) แอดมินสร้างลิงก์จากไฟล์หน้าแอดมินบนคอมตัวเอง (ไม่อยู่บนเว็บ) ผู้เล่นกดลิงก์ ใส่ชื่อ Xbox แล้วเข้าห้องเสียงกับเซิร์ฟเกมได้เลย ลิงก์เก่า `docs/join.html` จะบอกให้ขอลิงก์ใหม่
- **ไม่ต้องพิมพ์คำสั่ง** ในเกมจะเด้งหน้าต่างให้กดยืนยันแค่ครั้งแรก ครั้งต่อไประบบเชื่อมให้อัตโนมัติ (`/vcbind <รหัส>` ยังใช้เป็นทางสำรองได้)
- **ไม่ต้องล็อกอินบัญชีใด ๆ**

## ส่วนประกอบ

| ส่วน | ที่อยู่ในโปรเจกต์นี้ | ใช้ทำอะไร |
|---|---|---|
| แอปผู้เล่น | `VoiceCraft.Client/*` | ใช้ไมค์และเล่นเสียง |
| เซิร์ฟเวอร์เสียง | `VoiceCraft.Server` | รับเสียงแล้วส่งต่อให้ผู้เล่นที่อยู่ใกล้กัน |
| แอดออน Bedrock | `DOGSKIN.Addon` | ส่งตำแหน่งผู้เล่นจาก BDS ไปให้เซิร์ฟเวอร์เสียง |
| แบรนด์ / สคริปต์ | `dogskin/` | โลโก้, สคริปต์ rebrand, สคริปต์แพ็กแอดออน และคู่มือ |

## ดาวน์โหลด

ไปที่หน้า **Releases** ของ repo นี้ ระบบ GitHub Actions จะ build ไฟล์ทั้งหมดให้อัตโนมัติ
(ดูวิธีตั้งค่าได้ที่ [`dogskin/BUILD-TH.md`](dogskin/BUILD-TH.md))

คู่มือติดตั้งสำหรับเจ้าของเซิร์ฟเวอร์อยู่ที่ [`dogskin/server-README.txt`](dogskin/server-README.txt)

## อัปเดตตาม VoiceCraft ต้นฉบับ

```bash
git remote add upstream https://github.com/AvionBlock/VoiceCraft.git
git fetch upstream && git merge upstream/master
python3 dogskin/tools/rebrand.py . DOGSKIN.Addon dogskin/brand
```
สคริปต์ rebrand รันซ้ำกี่ครั้งก็ได้ ถ้า VoiceCraft เปลี่ยนไฟล์ไหนจนสคริปต์หาข้อความไม่เจอ สคริปต์จะหยุดและบอกว่าต้องแก้ตรงไหน

## เครดิตและสัญญาอนุญาต (สำคัญ)

DOGSKIN Voice ทำโดยทีม DOGSKIN สร้างต่อจากโปรแกรมโอเพนซอร์สเหล่านี้:

| โปรแกรม | ผู้พัฒนา | สัญญาอนุญาต | ใช้ทำอะไรใน DOGSKIN |
|---|---|---|---|
| [VoiceCraft](https://github.com/AvionBlock/VoiceCraft) / [VoiceCraft.Addon](https://github.com/AvionBlock/VoiceCraft.Addon) | SineVector241, Miniontoby และผู้ร่วมพัฒนา | GPL-3.0 | โปรเจกต์ต้นฉบับ |
| [Mumla](https://gitlab.com/quite/mumla) / [Humla](https://gitlab.com/quite/humla) | Daniel Lublin, Andrew Comminos และผู้ร่วมพัฒนา | GPL-3.0 | แอป Android (`dogskin/mumble/android`) |
| [Mumble](https://github.com/mumble-voip/mumble) | The Mumble Developers | BSD-3-Clause | เซิร์ฟเวอร์เสียง (`dogskin/mumble/server`) และโปรแกรมบนคอม |

ส่วนที่ดัดแปลงจากโปรแกรม GPL-3.0 ใช้สัญญาอนุญาต **GNU GPL v3.0** (ดู [`LICENSE.md`](LICENSE.md))
ไฟล์เซิร์ฟเวอร์เสียงที่ build แล้วแนบสัญญาของ Mumble ไว้ใน `LICENSE-Mumble.txt`

ตามเงื่อนไข GPL-3.0 ถ้าแจกจ่ายหรือขาย DOGSKIN ต้อง:
- ให้ซอร์สโค้ดของเวอร์ชันที่แจกด้วย
- เก็บเครดิตและไฟล์ LICENSE ไว้เหมือนเดิม
- ใช้สัญญาอนุญาต GPL-3.0 เหมือนเดิม

### ชื่อและโลโก้

ชื่อ **DOGSKIN** และโลโก้ (`dogskin/brand/`) เป็นของทีม DOGSKIN สัญญาอนุญาต GPL-3.0 ไม่ได้ให้สิทธิ์ใช้ชื่อหรือโลโก้นี้
(GPL-3.0 ข้อ 7 (e)) ใครดัดแปลงแล้วแจกต่อ ต้องเปลี่ยนเป็นชื่อและโลโก้ของตัวเอง

ไม่ใช่ผลิตภัณฑ์ทางการของ Minecraft ไม่ได้รับการรับรองหรือเกี่ยวข้องกับ Mojang หรือ Microsoft

README ต้นฉบับของ VoiceCraft อยู่ที่ [`README.VoiceCraft.md`](README.VoiceCraft.md)
