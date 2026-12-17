const $ = id => document.getElementById(id);
const supabaseClient = window.supabase.createClient(
  window.STUDENT_SPACE_SUPABASE_URL,
  window.STUDENT_SPACE_SUPABASE_PUBLISHABLE_KEY
);
const BUCKET = 'student-files';
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set([
  'application/pdf', 'image/jpeg', 'image/png',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]);
let currentUser = null;
let isAdmin = false;
let students = [];
let activeFilter = 'all';
let editingStudentId = null;

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2800);
}
function fail(error, fallback = 'เกิดข้อผิดพลาด') {
  console.error(error);
  toast(error?.message || fallback);
}
function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
function formatDate(value, withTime = false) {
  return new Date(value).toLocaleString('th-TH', withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { dateStyle: 'medium' });
}
function studentLoginAlias(studentCode) {
  const normalized = studentCode.trim().toLowerCase();
  const hex = Array.from(new TextEncoder().encode(normalized),
    byte => byte.toString(16).padStart(2, '0')).join('');
  return `student-${hex}@student-space.local`;
}
function setLoginView() {
  currentUser = null;
  isAdmin = false;
  $('appView').classList.add('hidden');
  $('loginView').classList.remove('hidden');
  $('password').value = '';
}
function setProfileValue(index, value) {
  const target = document.querySelectorAll('.info-grid > div b')[index];
  if (target) target.textContent = value || '-';
}
async function showApp(user) {
  if (!user) return setLoginView();
  currentUser = user;
  isAdmin = user.app_metadata?.role === 'admin';
  $('loginView').classList.add('hidden');
  $('appView').classList.remove('hidden');
  $('adminPanel').classList.toggle('hidden', !isAdmin);
  $('adminFileTools').classList.toggle('hidden', !isAdmin);
  $('editProfile').classList.toggle('hidden', isAdmin);
  $('welcomeName').textContent = isAdmin
    ? 'ผู้ดูแลระบบ'
    : (user.user_metadata?.full_name || 'นักศึกษา');
  $('topTitle').textContent = isAdmin ? 'จัดการระบบ' : 'ภาพรวม';
  document.querySelector('.side-label').textContent = isAdmin ? 'เมนูผู้ดูแลระบบ' : 'เมนูหลัก';

  if (isAdmin) {
    $('profileName').textContent = 'ผู้ดูแลระบบ';
    $('profileId').textContent = '-';
    setProfileValue(0, 'ผู้ดูแลระบบ');
    setProfileValue(1, '-');
    setProfileValue(2, '-');
    setProfileValue(3, '-');
    setProfileValue(4, '-');
    setProfileValue(5, 'บัญชีผู้ดูแลระบบ');
    setProfileValue(6, '-');
    await loadStudents();
  } else {
    await loadProfile();
  }
  await Promise.all([loadDocuments(), loadActivity()]);
}
async function loadProfile() {
  const { data, error } = await supabaseClient.from('student_profiles')
    .select('*').eq('id', currentUser.id).maybeSingle();
  if (error) return fail(error, 'โหลดข้อมูลส่วนตัวไม่สำเร็จ');
  if (!data) {
    toast('ไม่พบข้อมูลประวัตินักศึกษา กรุณาติดต่อผู้ดูแลระบบ');
    return;
  }
  $('welcomeName').textContent = data.full_name || 'นักศึกษา';
  $('profileName').textContent = data.full_name || '-';
  $('profileId').textContent = data.student_code || '-';
  setProfileValue(0, data.full_name);
  setProfileValue(1, data.student_code);
  setProfileValue(2, data.education_level || 'ปวส.');
  setProfileValue(3, data.department);
  setProfileValue(4, data.year_level);
  setProfileValue(5, 'ใช้รหัสนักศึกษาเข้าสู่ระบบ');
  setProfileValue(6, data.phone);
  $('editName').value = data.full_name || '';
  $('editId').value = data.student_code || '';
  $('editId').disabled = true;
}
async function loadStudents() {
  const { data, error } = await supabaseClient.from('student_profiles')
    .select('id,student_code,full_name,department').order('student_code');
  if (error) return fail(error, 'โหลดรายชื่อนักศึกษาไม่สำเร็จ');
  students = data || [];
  const body = $('studentRows');
  body.innerHTML = '';
  students.forEach(student => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${escapeHtml(student.student_code)}</td>
      <td>${escapeHtml(student.full_name)}</td>
      <td>${escapeHtml(student.department || '-')}</td>
      <td><span class="file-status">มีบัญชี</span></td>
      <td><button class="mini-action edit-student">แก้ไข</button>
      <button class="mini-action danger delete-student">ลบ</button></td>`;
    tr.querySelector('.edit-student').onclick = () => editStudent(student);
    tr.querySelector('.delete-student').onclick = () => deleteStudent(student);
    body.appendChild(tr);
  });
  if (!students.length) body.innerHTML = '<tr><td colspan="5">ยังไม่มีบัญชีนักศึกษา</td></tr>';
}
function openStudentModal(student = null) {
  editingStudentId = student?.id || null;
  $('adminModalTitle').textContent = student ? 'แก้ไขข้อมูลนักศึกษา' : 'เพิ่มข้อมูลนักศึกษา';
  $('adminStudentCode').value = student?.student_code || '';
  $('adminStudentName').value = student?.full_name || '';
  $('adminStudentDept').value = student?.department || '';
  $('saveAdminStudent').textContent = student ? 'บันทึก' : 'บันทึก';
  $('adminModal').classList.remove('hidden');
}
async function editStudent(student) {
  openStudentModal(student);
}
async function saveStudentAdmin() {
  const student_code = $('adminStudentCode').value.trim();
  const full_name = $('adminStudentName').value.trim();
  const department = $('adminStudentDept').value.trim();
  if (!student_code || !full_name) return toast('กรุณากรอกรหัสนักศึกษาและชื่อ-นามสกุล');

  let password = '';
  if (!editingStudentId) {
    password = prompt('กำหนดรหัสผ่านเริ่มต้นให้นักศึกษา (อย่างน้อย 8 ตัวอักษร)');
    if (password === null) return;
    if (password.length < 8) return toast('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
  } else {
    const changePassword = confirm('ต้องการเปลี่ยนรหัสผ่านของนักศึกษารายนี้ด้วยหรือไม่?');
    if (changePassword) {
      password = prompt('กำหนดรหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)');
      if (password === null) password = '';
      if (password && password.length < 8) return toast('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
    }
  }
  const btn = $('saveAdminStudent');
  btn.disabled = true;
  try {
    if (editingStudentId) {
      const { data, error } = await supabaseClient.functions.invoke('admin-students', {
        body: { action: 'update_student', user_id: editingStudentId, student_code, full_name, department }
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (password) {
        const { data: resetData, error: resetError } = await supabaseClient.functions.invoke('admin-students', {
          body: { action: 'reset_student_password', user_id: editingStudentId, password }
        });
        if (resetError) throw resetError;
        if (resetData?.error) throw new Error(resetData.error);
      }
    } else {
      const { data, error } = await supabaseClient.functions.invoke('admin-students', {
        body: { action: 'create_student', password, student_code, full_name, department }
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
    }
    $('adminModal').classList.add('hidden');
    toast(editingStudentId ? 'บันทึกข้อมูลนักศึกษาแล้ว' : 'สร้างบัญชีนักศึกษาแล้ว');
    await Promise.all([loadStudents(), loadActivity()]);
  } catch (error) {
    fail(error, 'บันทึกข้อมูลนักศึกษาไม่สำเร็จ');
  } finally {
    btn.disabled = false;
  }
}
async function deleteStudent(student) {
  if (!confirm(`ยืนยันลบบัญชี ${student.full_name} (${student.student_code}) และเอกสารทั้งหมดหรือไม่?`)) return;
  const { data, error } = await supabaseClient.functions.invoke('admin-students', {
    body: { action: 'delete_student', user_id: student.id }
  });
  if (error) return fail(error, 'ลบบัญชีนักศึกษาไม่สำเร็จ');
  if (data?.error) return toast(data.error);
  toast(data?.message || 'ลบบัญชีนักศึกษาแล้ว');
  await Promise.all([loadStudents(), loadDocuments(), loadActivity()]);
}
async function loadDocuments() {
  const { data, error } = await supabaseClient.from('student_documents')
    .select('*').order('created_at', { ascending: false });
  if (error) return fail(error, 'โหลดเอกสารไม่สำเร็จ');
  const body = $('fileRows');
  body.innerHTML = '';
  (data || []).forEach(doc => {
    const type = doc.mime_type?.includes('pdf') ? 'pdf'
      : (doc.mime_type?.startsWith('image/') ? 'image' : 'other');
    const size = doc.file_size ? (doc.file_size / 1024 / 1024).toFixed(2) + ' MB' : '-';
    const tr = document.createElement('tr');
    tr.dataset.type = type;
    const iconLabel = type === 'pdf' ? 'PDF' : type === 'image' ? 'IMG' : 'FILE';
    const iconClass = type === 'pdf' ? 'pdf' : type === 'image' ? 'image' : 'doc';
    tr.innerHTML = `<td><span class="file-icon ${iconClass}">${iconLabel}</span><b>${escapeHtml(doc.file_name)}</b></td>
      <td>${escapeHtml(doc.mime_type || 'ไฟล์')}</td>
      <td>${formatDate(doc.created_at)}</td><td>${size}</td>
      <td><span class="file-status">จัดเก็บแล้ว</span></td>
      <td><button class="mini-action download">ดาวน์โหลด</button>
      <button class="mini-action danger delete">ลบ</button></td>`;
    tr.querySelector('.download').onclick = () => downloadDocument(doc);
    tr.querySelector('.delete').onclick = () => deleteDocument(doc);
    body.appendChild(tr);
  });
  if (!data?.length) body.innerHTML = '<tr><td colspan="6">ยังไม่มีเอกสาร</td></tr>';
  const foot = document.querySelector('.table-foot');
  if (foot) foot.firstChild.textContent = `แสดงเอกสาร ${data?.length || 0} รายการ `;
  const count = document.querySelector('.stats-grid .stat-card strong');
  if (count) count.innerHTML = `${data?.length || 0} <em>ไฟล์</em>`;
  applyFileFilter();
}
function applyFileFilter() {
  document.querySelectorAll('#fileRows tr').forEach(row => {
    const typeMatch = activeFilter === 'all' || row.dataset.type === activeFilter;
    const query = $('searchFiles').value.trim().toLowerCase();
    row.style.display = typeMatch && (!query || row.textContent.toLowerCase().includes(query)) ? '' : 'none';
  });
}
async function logActivity(action, description, documentId = null) {
  const { error } = await supabaseClient.from('activity_logs').insert({
    owner_id: currentUser.id, action, description, document_id: documentId
  });
  if (error) console.warn('Activity log:', error.message);
}
async function loadActivity() {
  const { data, error } = await supabaseClient.from('activity_logs')
    .select('*').order('created_at', { ascending: false }).limit(30);
  if (error) return fail(error, 'โหลดประวัติกิจกรรมไม่สำเร็จ');
  const panel = document.querySelector('.activity-panel');
  panel.querySelectorAll('.activity').forEach(row => row.remove());
  (data || []).slice(0, 5).forEach(item => {
    const row = document.createElement('div');
    row.className = 'activity';
    row.innerHTML = `<span class="activity-icon mint">↑</span><div><b>${escapeHtml(item.action)}</b>
      <small>${escapeHtml(item.description || '')}</small></div><time>${formatDate(item.created_at, true)}</time>`;
    panel.appendChild(row);
  });
  const historyPanel = document.querySelector('.history-panel');
  historyPanel.querySelectorAll('.history-row').forEach(row => row.remove());
  (data || []).forEach(item => {
    const row = document.createElement('div');
    row.className = 'history-row';
    row.innerHTML = `<span class="activity-icon mint">↑</span><div><b>${escapeHtml(item.action)}${item.description ? ' · ' + escapeHtml(item.description) : ''}</b>
      <small>${formatDate(item.created_at, true)}</small></div><span class="history-done">สำเร็จ</span>`;
    historyPanel.appendChild(row);
  });
  const logCount = document.querySelectorAll('.stats-grid .stat-card strong')[1];
  if (logCount) logCount.innerHTML = `${data?.length || 0} <em>รายการ</em>`;
}
async function downloadDocument(doc) {
  const { data, error } = await supabaseClient.storage.from(BUCKET)
    .createSignedUrl(doc.storage_path, 60);
  if (error) return fail(error, 'ดาวน์โหลดเอกสารไม่สำเร็จ');
  const a = document.createElement('a');
  a.href = data.signedUrl;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.click();
  await logActivity('ดาวน์โหลดเอกสาร', doc.file_name, doc.id);
  await loadActivity();
}
async function deleteDocument(doc) {
  if (!confirm(`ยืนยันลบไฟล์ “${doc.file_name}” หรือไม่?`)) return;
  const { error: storageError } = await supabaseClient.storage.from(BUCKET).remove([doc.storage_path]);
  if (storageError) return fail(storageError, 'ลบไฟล์ไม่สำเร็จ');
  const { error } = await supabaseClient.from('student_documents').delete().eq('id', doc.id);
  if (error) return fail(error, 'ลบข้อมูลเอกสารไม่สำเร็จ');
  await logActivity('ลบเอกสาร', doc.file_name);
  toast('ลบเอกสารแล้ว');
  await Promise.all([loadDocuments(), loadActivity()]);
}
async function uploadDocument(file) {
  if (!file || !currentUser) return;
  if (!ALLOWED_TYPES.has(file.type)) return toast('รองรับ PDF, JPG, PNG, DOC, DOCX, XLS และ XLSX เท่านั้น');
  if (file.size > MAX_FILE_SIZE) return toast('ไฟล์ต้องมีขนาดไม่เกิน 10 MB');
  const safeName = file.name.replace(/[^\w.\-ก-๙]/g, '_');
  const path = `${currentUser.id}/${crypto.randomUUID()}-${safeName}`;
  const { error: uploadError } = await supabaseClient.storage.from(BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) return fail(uploadError, 'อัปโหลดไฟล์ไม่สำเร็จ');
  const { data, error } = await supabaseClient.from('student_documents').insert({
    owner_id: currentUser.id, file_name: file.name, storage_path: path,
    mime_type: file.type, file_size: file.size
  }).select().single();
  if (error) {
    await supabaseClient.storage.from(BUCKET).remove([path]);
    return fail(error, 'บันทึกรายละเอียดเอกสารไม่สำเร็จ');
  }
  await logActivity('อัปโหลดเอกสาร', file.name, data.id);
  toast('อัปโหลดเอกสารสำเร็จ');
  await Promise.all([loadDocuments(), loadActivity()]);
}

$('loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  const identifier = $('studentId').value.trim();
  const email = identifier.includes('@') ? identifier : studentLoginAlias(identifier);
  const password = $('password').value;
  const submit = event.submitter || $('loginForm').querySelector('[type="submit"]');
  submit.disabled = true;
  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  submit.disabled = false;
  if (error) return toast('เข้าสู่ระบบไม่สำเร็จ กรุณาตรวจสอบชื่อผู้ใช้และรหัสผ่าน');
  await showApp(data.user);
});
$('togglePass').onclick = () => {
  const p = $('password');
  p.type = p.type === 'password' ? 'text' : 'password';
  $('togglePass').textContent = p.type === 'password' ? 'แสดง' : 'ซ่อน';
};
$('forgot').onclick = event => {
  event.preventDefault();
  toast('กรุณาติดต่อผู้ดูแลระบบเพื่อกำหนดรหัสผ่านใหม่');
};
$('logoutBtn').onclick = async () => {
  const { error } = await supabaseClient.auth.signOut();
  if (error) return fail(error, 'ออกจากระบบไม่สำเร็จ');
  setLoginView();
};
function showPage(page) {
  $('profilePage').classList.toggle('hidden', page !== 'profile');
  $('filesPage').classList.toggle('hidden', page !== 'files');
  document.querySelectorAll('.nav-item').forEach(button =>
    button.classList.toggle('active', button.dataset.page === page));
  $('topTitle').textContent = page === 'profile'
    ? (isAdmin ? 'จัดการข้อมูลนักศึกษา' : 'ภาพรวม')
    : 'คลังเอกสาร';
}
document.querySelectorAll('.nav-item').forEach(button => {
  button.onclick = () => showPage(button.dataset.page);
});
$('editProfile').onclick = () => {
  $('editModal').classList.remove('hidden');
  $('editName').focus();
};
$('closeModal').onclick = () => $('editModal').classList.add('hidden');
$('saveProfile').onclick = async () => {
  const full_name = $('editName').value.trim();
  if (!full_name) return toast('กรุณากรอกชื่อ-นามสกุล');
  const { error } = await supabaseClient.from('student_profiles')
    .update({ full_name, updated_at: new Date().toISOString() }).eq('id', currentUser.id);
  if (error) return fail(error, 'บันทึกข้อมูลส่วนตัวไม่สำเร็จ');
  $('editModal').classList.add('hidden');
  await logActivity('แก้ไขข้อมูลส่วนตัว', full_name);
  await Promise.all([loadProfile(), loadActivity()]);
  toast('บันทึกข้อมูลแล้ว');
};
$('uploadBtn').onclick = () => $('filePicker').click();
$('filePicker').onchange = event => {
  uploadDocument(event.target.files?.[0]);
  event.target.value = '';
};
document.querySelectorAll('.tab').forEach(tab => {
  tab.onclick = () => {
    document.querySelectorAll('.tab').forEach(item => item.classList.remove('active'));
    tab.classList.add('active');
    activeFilter = tab.dataset.filter;
    applyFileFilter();
  };
});
$('searchFiles').addEventListener('input', applyFileFilter);
$('addStudentBtn').onclick = () => openStudentModal();
$('closeAdminModal').onclick = () => $('adminModal').classList.add('hidden');
$('saveAdminStudent').onclick = saveStudentAdmin;
$('adminAddFile').onclick = () => {
  if (!isAdmin) return;
  $('filePicker').click();
};

(async function initialize() {
  const { data: { session }, error } = await supabaseClient.auth.getSession();
  if (error) console.error(error);
  if (session?.user) {
    const { data: { user }, error: userError } = await supabaseClient.auth.getUser();
    if (userError) console.error(userError);
    if (user) await showApp(user);
  }
  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' || !session?.user) {
      setLoginView();
    } else if (['SIGNED_IN', 'TOKEN_REFRESHED', 'USER_UPDATED'].includes(event)) {
      queueMicrotask(() => showApp(session.user));
    }
  });
})();
