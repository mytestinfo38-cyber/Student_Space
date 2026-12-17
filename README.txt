STUDENT SPACE — เชื่อมต่อ Supabase โดยคง UX/UI ต้นฉบับ

สิ่งที่คงไว้
- index.html และ style.css ยึดโครงสร้างและการออกแบบจากไฟล์ต้นฉบับ
- ไม่มีการปรับสี ฟอนต์ Layout เมนู หรือองค์ประกอบตกแต่ง
- เพิ่มเฉพาะไฟล์ตั้งค่าและ JavaScript สำหรับเชื่อมต่อ Supabase รวมถึงช่องเลือกไฟล์ที่ซ่อนไว้ (ไม่เปลี่ยนหน้าตา)

ความสามารถที่เชื่อมต่อ
- Login / Logout ผ่าน Supabase Auth
- นักศึกษา Login ด้วยรหัสนักศึกษาและรหัสผ่าน (ไม่ต้องใช้อีเมลจริง)
- Admin อ่าน/แก้ไข/ลบบัญชีนักศึกษา และกำหนดรหัสผ่านเริ่มต้นหรือรีเซ็ตผ่าน Edge Function
- อ่าน/แก้ไขประวัติส่วนตัวของผู้ใช้ที่เข้าสู่ระบบ
- อัปโหลด ดาวน์โหลด และลบเอกสารใน Private Storage
- บันทึกประวัติการใช้งานใน activity_logs
- ตรวจสิทธิ์ Admin จาก app_metadata.role เท่านั้น

ตั้งค่าโปรเจกต์
1. เปิด Supabase Dashboard ของโปรเจกต์ที่กำหนด
2. ไป SQL Editor > New query แล้วรัน supabase_schema.sql
3. ตรวจสอบ Storage ว่ามี bucket student-files และเป็น Private (SQL จะสร้าง/ตั้งค่าให้อัตโนมัติ)
4. ตรวจสอบ Authentication > Providers ว่า Email provider เปิดใช้งาน
5. ตรวจสอบ config.js ให้ Project URL และ Publishable key ตรงกับโปรเจกต์
   - Publishable key ใช้ใน browser ได้เมื่อเปิด RLS และตั้ง policies ถูกต้อง
   - ห้ามใส่ service_role หรือ secret key ใน config.js
6. Deploy Edge Function admin-students (หากยังไม่ได้ deploy):
   supabase functions deploy admin-students
   ต้องตั้งค่า secrets SUPABASE_URL, SUPABASE_ANON_KEY และ SUPABASE_SERVICE_ROLE_KEY ใน Supabase Function environment
7. สร้างบัญชี Admin ใน Authentication > Users แล้วกำหนด app_metadata:
   {"role":"admin"}
   ต้องกำหนดผ่าน Dashboard/Backend ที่เชื่อถือได้เท่านั้น จากนั้นออกจากระบบและเข้าสู่ระบบใหม่
8. Admin เพิ่มบัญชีนักศึกษาผ่านหน้าเว็บ กำหนดรหัสผ่านเริ่มต้นอย่างน้อย 8 ตัวอักษร
9. นักศึกษาเข้าสู่ระบบด้วย student_code และรหัสผ่านที่ Admin กำหนด

รูปแบบบัญชีโดยไม่ใช้อีเมลจริง
- Supabase Auth ใช้ email/password ภายใน จึงสร้างอีเมล alias จากรหัสนักศึกษาโดยอัตโนมัติ เช่น student-<hex>@student-space.local
- Alias เป็นตัวระบุภายใน ไม่มี mailbox จริง และระบบไม่ส่งอีเมล
- หาก Admin ใช้อีเมลที่มีอยู่เดิม สามารถกรอกอีเมลนั้นในช่องชื่อผู้ใช้ได้
- ลืมรหัสผ่าน: ติดต่อ Admin เพื่อให้ตั้งรหัสผ่านใหม่ ไม่มี email password reset

การทดสอบก่อนใช้งานจริง
- สร้างบัญชีนักศึกษา A และ B ผ่าน Admin
- Login A เพิ่ม/แก้ไข profile และอัปโหลดเอกสาร
- Logout แล้ว Login B และตรวจว่า B ไม่สามารถอ่าน/แก้ไข/ลบข้อมูลหรือไฟล์ของ A
- ทดสอบ Admin ว่าจัดการบัญชีนักศึกษาและเอกสารได้
- ทดสอบ Logout, ชนิดไฟล์ที่ไม่อนุญาต และไฟล์เกิน 10 MB
- ตรวจ Console/Network ว่าไม่มี secret/service_role key

ข้อจำกัด/สถานะ
- การเชื่อมต่อจะใช้งานได้เมื่อ Supabase Project, SQL, config.js และ Edge Function ถูกตั้งค่าครบ
- ต้องสร้างบัญชีทดสอบและทำ E2E test ด้วยผู้ใช้จริงก่อนส่งงาน
- GitHub Pages เป็น static hosting; หากนำขึ้นเว็บให้เผยแพร่เฉพาะ frontend และไม่ใส่ secret key
