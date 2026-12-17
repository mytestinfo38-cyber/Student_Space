import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
})

// Supabase Auth still requires an email-shaped identifier. This reserved local-only
// alias is generated from the student code; no real mailbox is used and no email is sent.
function studentLoginAlias(studentCode: string) {
  const normalized = studentCode.trim().toLowerCase()
  const hex = Array.from(new TextEncoder().encode(normalized), byte => byte.toString(16).padStart(2, '0')).join('')
  return `student-${hex}@student-space.local`
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const authorization = req.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401)

  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } })
  const { data: { user }, error: authError } = await caller.auth.getUser()
  if (authError || !user || user.app_metadata?.role !== 'admin') return json({ error: 'เฉพาะผู้ดูแลระบบเท่านั้น' }, 403)

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'Invalid JSON' }, 400) }

  if (body.action === 'create_student') {
    const studentCode = String(body.student_code ?? '').trim()
    const fullName = String(body.full_name ?? '').trim()
    const department = String(body.department ?? '').trim()
    const password = String(body.password ?? '')
    if (!studentCode || !fullName || password.length < 8) return json({ error: 'กรุณากรอกรหัสนักศึกษา ชื่อ และรหัสผ่านอย่างน้อย 8 ตัวอักษร' }, 400)
    if (studentCode.length > 40 || fullName.length > 160 || department.length > 160 || password.length > 72) return json({ error: 'ข้อมูลยาวเกินกำหนด' }, 400)

    const email = studentLoginAlias(studentCode)
    const { data, error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { full_name: fullName, student_code: studentCode },
    })
    if (error || !data.user) return json({ error: error?.message ?? 'สร้างบัญชีไม่สำเร็จ' }, 400)
    const { error: profileError } = await admin.from('student_profiles').insert({
      id: data.user.id, student_code: studentCode, full_name: fullName,
      email: null, department, education_level: 'ปวส.',
    })
    if (profileError) {
      await admin.auth.admin.deleteUser(data.user.id)
      return json({ error: profileError.message }, 400)
    }
    await admin.from('activity_logs').insert({ owner_id: user.id, action: 'สร้างบัญชีนักศึกษา', description: studentCode + ' - ' + fullName })
    return json({ ok: true, user_id: data.user.id, message: 'สร้างบัญชีสำเร็จ นักศึกษาสามารถเข้าสู่ระบบด้วยรหัสนักศึกษาและรหัสผ่านได้ทันที' })
  }

  if (body.action === 'update_student') {
    const userId = String(body.user_id ?? '')
    const studentCode = String(body.student_code ?? '').trim()
    const fullName = String(body.full_name ?? '').trim()
    const department = String(body.department ?? '').trim()
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(userId) || !studentCode || !fullName) return json({ error: 'กรุณากรอกข้อมูลนักศึกษาให้ครบ' }, 400)
    if (studentCode.length > 40 || fullName.length > 160 || department.length > 160) return json({ error: 'ข้อมูลยาวเกินกำหนด' }, 400)
    const { data: targetResult, error: targetError } = await admin.auth.admin.getUserById(userId)
    if (targetError || !targetResult.user) return json({ error: 'ไม่พบบัญชีผู้ใช้' }, 404)
    if (targetResult.user.app_metadata?.role === 'admin') return json({ error: 'ไม่สามารถแก้ไขบัญชี Admin ผ่านเมนูนักศึกษา' }, 403)
    const { data: duplicateProfile, error: duplicateError } = await admin.from('student_profiles').select('id').eq('student_code', studentCode).neq('id', userId).maybeSingle()
    if (duplicateError) return json({ error: duplicateError.message }, 400)
    if (duplicateProfile) return json({ error: 'รหัสนักศึกษานี้มีอยู่ในระบบแล้ว' }, 409)
    const email = studentLoginAlias(studentCode)
    const { error: authUpdateError } = await admin.auth.admin.updateUserById(userId, {
      email, email_confirm: true, user_metadata: { ...targetResult.user.user_metadata, full_name: fullName, student_code: studentCode },
    })
    if (authUpdateError) return json({ error: authUpdateError.message }, 400)
    const { error: profileError } = await admin.from('student_profiles').update({
      student_code: studentCode, full_name: fullName, department, email: null, updated_at: new Date().toISOString(),
    }).eq('id', userId)
    if (profileError) return json({ error: profileError.message }, 400)
    await admin.from('activity_logs').insert({ owner_id: user.id, action: 'ผู้ดูแลแก้ไขข้อมูลนักศึกษา', description: studentCode + ' - ' + fullName })
    return json({ ok: true, message: 'บันทึกข้อมูลนักศึกษาแล้ว' })
  }

  if (body.action === 'reset_student_password') {
    const userId = String(body.user_id ?? '')
    const password = String(body.password ?? '')
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(userId) || password.length < 8 || password.length > 72) return json({ error: 'รหัสผู้ใช้หรือรหัสผ่านไม่ถูกต้อง (รหัสผ่านอย่างน้อย 8 ตัวอักษร)' }, 400)
    const { data: targetResult, error: targetError } = await admin.auth.admin.getUserById(userId)
    if (targetError || !targetResult.user) return json({ error: 'ไม่พบบัญชีผู้ใช้' }, 404)
    if (targetResult.user.app_metadata?.role === 'admin') return json({ error: 'ไม่อนุญาตให้เปลี่ยนรหัสผ่าน Admin ผ่านเมนูนักศึกษา' }, 403)
    const { data: profile, error: profileError } = await admin.from('student_profiles').select('student_code,full_name').eq('id', userId).maybeSingle()
    if (profileError || !profile) return json({ error: 'บัญชีนี้ไม่ใช่บัญชีนักศึกษาในระบบ' }, 404)
    const { error } = await admin.auth.admin.updateUserById(userId, { password })
    if (error) return json({ error: error.message }, 400)
    await admin.from('activity_logs').insert({ owner_id: user.id, action: 'ผู้ดูแลเปลี่ยนรหัสผ่านนักศึกษา', description: profile.student_code + ' - ' + profile.full_name })
    return json({ ok: true, message: 'เปลี่ยนรหัสผ่านแล้ว' })
  }

  if (body.action === 'delete_student') {
    const userId = String(body.user_id ?? '')
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(userId)) return json({ error: 'รหัสผู้ใช้ไม่ถูกต้อง' }, 400)
    if (userId === user.id) return json({ error: 'ไม่สามารถลบบัญชีผู้ดูแลที่กำลังใช้งานได้' }, 400)
    const { data: targetResult, error: targetError } = await admin.auth.admin.getUserById(userId)
    if (targetError || !targetResult.user) return json({ error: 'ไม่พบบัญชีผู้ใช้' }, 404)
    if (targetResult.user.app_metadata?.role === 'admin') return json({ error: 'ไม่อนุญาตให้ลบบัญชีผู้ดูแลระบบผ่านเมนูนักศึกษา' }, 403)
    const { data: targetProfile, error: profileLookupError } = await admin.from('student_profiles').select('id').eq('id', userId).maybeSingle()
    if (profileLookupError || !targetProfile) return json({ error: 'บัญชีนี้ไม่ใช่บัญชีนักศึกษาในระบบ' }, 404)

    const paths: string[] = []
    let offset = 0
    while (true) {
      const { data: objects, error: listError } = await admin.storage.from('student-files').list(userId, { limit: 1000, offset })
      if (listError) return json({ error: 'อ่านรายการไฟล์ไม่สำเร็จ: ' + listError.message }, 400)
      paths.push(...(objects ?? []).filter((item) => item.id).map((item) => userId + '/' + item.name))
      if (!objects || objects.length < 1000) break
      offset += 1000
    }
    for (let i = 0; i < paths.length; i += 100) {
      const { error: removeError } = await admin.storage.from('student-files').remove(paths.slice(i, i + 100))
      if (removeError) return json({ error: 'ลบไฟล์ไม่สำเร็จ: ' + removeError.message }, 400)
    }
    const { error } = await admin.auth.admin.deleteUser(userId)
    if (error) return json({ error: error.message }, 400)
    await admin.from('activity_logs').insert({ owner_id: user.id, action: 'ลบบัญชีนักศึกษา', description: userId })
    return json({ ok: true, message: 'ลบบัญชีนักศึกษาและไฟล์ที่จัดเก็บแล้ว' })
  }
  return json({ error: 'Unsupported action' }, 400)
})