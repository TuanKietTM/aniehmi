const DB_STORAGE_KEY = 'anie_cms_emog_db_v4_no_id';
const SCHEMA_STORAGE_KEY = 'anie_cms_emog_schema_v4_no_id';
const API_BASE = window.location.origin;

// ── Member authentication (server-side; the token is issued by /api/auth/login) ──
const AUTH_TOKEN_KEY = 'anie_cms_token';
function getAuthToken() { try { return localStorage.getItem(AUTH_TOKEN_KEY); } catch (e) { return null; } }
function setAuthToken(t) { try { t ? localStorage.setItem(AUTH_TOKEN_KEY, t) : localStorage.removeItem(AUTH_TOKEN_KEY); } catch (e) { /* ignore */ } }
// Attach the token to every same-origin /api call; tell the page when the server rejects it.
(function () {
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const isApi = url.startsWith(API_BASE + '/api/') || url.startsWith('/api/');
    const token = getAuthToken();
    if (isApi && token && !(init.headers && init.headers.Authorization)) {
      init = { ...init, headers: { ...(init.headers || {}), Authorization: 'Bearer ' + token } };
    }
    const res = await nativeFetch(input, init);
    if (isApi && token && res.status === 401 && !url.includes('/api/auth/')) {
      window.dispatchEvent(new CustomEvent('anie-auth-expired'));
    }
    return res;
  };
})();

// ==========================================
// UI LANGUAGE: the public page is written in English. Vietnamese uses hand-written interface strings
// (index.html data-vi + the tr() strings here); other languages go through machine translation. The CMS stays Vietnamese.
// ==========================================
function getLang() { return window.ANIE_PAGE === 'cms' || window.ANIE_SITE_LANG === 'vi' ? 'vi' : 'en'; }
function tr(en, vi) { return getLang() === 'vi' ? vi : en; }

// ==========================================
// SAFE HTML: every value that comes from the database (records, column labels, options, captions, URLs…)
// goes through escapeHtml() before it is put into innerHTML, so text can never turn into markup or scripts.
// ==========================================
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
function escapeHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => HTML_ESCAPES[c]);
}
// For href: keeps web, e-mail and phone links and relative paths; anything else (javascript:, data:, …) becomes '#'.
// Use as escapeHtml(safeHref(url)).
function safeHref(url) {
  const s = String(url ?? '').trim();
  const scheme = s.replace(/[\u0000- \u007F]/g, '').match(/^([a-z][a-z0-9+.-]*):/i);
  return !scheme || /^(https?|mailto|tel)$/i.test(scheme[1]) ? s : '#';
}
// <img> with a fallback picture: the fallback URL is read from data-fallback (never pasted into the JS of onerror).
function imgFallbackAttrs(fallbackUrl) {
  return `data-fallback="${escapeHtml(fallbackUrl)}" onerror="this.onerror=null;this.src=this.dataset.fallback"`;
}

// English labels for the default columns (column labels stored in the CMS are Vietnamese).
const FIELD_LABELS_EN = {
  people: {
    avatar_url: 'Photo', name: 'Name', role_category: 'Role', title: 'Role', academic_rank: 'Academic title',
    research_focus: 'Research focus', email: 'Email', bio: 'Bio'
  },
  publications: {
    title: 'Title', pub_type: 'Publication type', type: 'Publication type', venue: 'Journal / Conference / Patent Office',
    domain: 'Field', year: 'Year', authors: 'Authors'
  },
  demos_products: {
    thumbnail_url: 'Cover image', video_url: 'Demo video', name: 'Project', project_status: 'Status', progress: 'Progress (%)',
    timeline: 'Timeline', target_condition: 'Target group', phase: 'Phase', tech_stack: 'Core technologies',
    status: 'Current stage', lead: 'Lead', team_members: 'Team members',
    resources_used: 'Resources (data, equipment, infrastructure)', funding: 'Funding', partners: 'Partners',
    next_milestone: 'Next milestone', description: 'Project description', results: 'Results'
  },
  news_collaboration: {
    cover_url: 'Cover image', title: 'Title', entry_type: 'Type', date_or_spec: 'Date / Partner group',
    summary: 'Summary / Contact', content: 'Details'
  }
};
function fieldLabel(tableName, col) {
  if (getLang() === 'vi') return col.label;
  return (FIELD_LABELS_EN[tableName] || {})[col.name] || col.label;
}

const PROJECT_STATUS_EN = {
  'Đang lên kế hoạch': 'Planning', 'Đang triển khai': 'In progress', 'Thử nghiệm / Pilot': 'Pilot',
  'Hoàn thành': 'Completed', 'Tạm dừng': 'On hold'
};
function projectStatusLabel(status) { return getLang() === 'vi' ? status : (PROJECT_STATUS_EN[status] || status); }

// Publication types: one paper can have several (multiselect, stored as "A, B").
const PUB_TYPE_OPTIONS = ['Systematic Review', 'Research Study', 'Journal Article', 'Conference Article', 'Patent'];
const PUB_TYPE_RENAMES = { 'Journal Paper': 'Journal Article', 'Conference Paper': 'Conference Article' };
const PUB_VENUE_COLUMN = { name: 'venue', label: 'Journal / Conference / Patent Office', type: 'text' };

const PROJECT_STATUS_OPTIONS = ['Đang lên kế hoạch', 'Đang triển khai', 'Thử nghiệm / Pilot', 'Hoàn thành', 'Tạm dừng'];
// Columns added when Demo became Projects; appended to schemas already stored on the server.
const PROJECT_EXTRA_COLUMN_NAMES = ['project_status', 'progress', 'timeline', 'lead', 'team_members', 'resources_used', 'funding', 'partners', 'next_milestone'];

// 5-Table Schema WITHOUT `id` field (all columns freely editable/deletable)
const DEFAULT_TABLE_SCHEMAS = {
  people: [
    { name: 'avatar_url', label: 'Ảnh đại diện', type: 'image' },
    { name: 'name', label: 'Họ và tên', type: 'text', required: true },
    {
      name: 'role_category', label: 'Vai trò', type: 'select', options: [
        'Core Leaders',
        'Core Researchers',
        'Master Students',
        'Undergraduate Students',
        'Alliance Cooperatives'
      ]
    },
    { name: 'title', label: 'Chức danh (mô tả vai trò)', type: 'text', required: true },
    { name: 'academic_rank', label: 'Học hàm / Học vị / Khóa', type: 'text' },
    { name: 'research_focus', label: 'Hướng nghiên cứu trọng tâm', type: 'text', required: true },
    { name: 'email', label: 'Email liên hệ', type: 'text' },
    { name: 'bio', label: 'Giới thiệu ngắn', type: 'textarea' }
  ],
  publications: [
    { name: 'title', label: 'Tên Công bố / Nghiên cứu Tổng quan', type: 'text', required: true },
    { name: 'pub_type', label: 'Loại công bố', type: 'multiselect', required: true, options: PUB_TYPE_OPTIONS.slice() },
    { ...PUB_VENUE_COLUMN },
    { name: 'domain', label: 'Lĩnh vực', type: 'tags', required: true },
    { name: 'year', label: 'Năm công bố', type: 'text', required: true },
    { name: 'authors', label: 'Nhóm tác giả thực hiện', type: 'text' }
  ],
  // Projects (dự án con). Table key kept as `demos_products` so existing records, videos and images stay intact.
  demos_products: [
    { name: 'thumbnail_url', label: 'Ảnh minh họa dự án (Tùy chọn)', type: 'image' },
    { name: 'video_url', label: 'Video Demo', type: 'video' },
    { name: 'name', label: 'Tên dự án con', type: 'text', required: true },
    { name: 'project_status', label: 'Trạng thái dự án', type: 'select', options: PROJECT_STATUS_OPTIONS },
    { name: 'progress', label: 'Tiến độ (%)', type: 'number' },
    { name: 'timeline', label: 'Thời gian thực hiện', type: 'text' },
    { name: 'target_condition', label: 'Đối tượng hỗ trợ', type: 'text', required: true },
    { name: 'phase', label: 'Pha tác động', type: 'select', options: ['Screening', 'Intervention', 'Both'] },
    { name: 'tech_stack', label: 'Công nghệ cốt lõi', type: 'text', required: true },
    { name: 'status', label: 'Mức độ hoàn thiện hiện tại', type: 'text', required: true },
    { name: 'lead', label: 'Chủ trì / Phụ trách', type: 'text' },
    { name: 'team_members', label: 'Nhân sự tham gia', type: 'text' },
    { name: 'resources_used', label: 'Nguồn lực triển khai (dữ liệu, thiết bị, hạ tầng)', type: 'textarea' },
    { name: 'funding', label: 'Kinh phí / Nguồn tài trợ', type: 'text' },
    { name: 'partners', label: 'Đơn vị phối hợp', type: 'text' },
    { name: 'next_milestone', label: 'Cột mốc tiếp theo', type: 'text' },
    { name: 'description', label: 'Mô tả dự án', type: 'textarea', required: true },
    { name: 'results', label: 'Kết quả', type: 'textarea' }
  ],
  news_collaboration: [
    { name: 'cover_url', label: 'Ảnh minh họa sự kiện (Tùy chọn)', type: 'image' },
    { name: 'title', label: 'Tiêu đề Tin tức / Tên Đơn vị Đối tác', type: 'text', required: true },
    {
      name: 'entry_type', label: 'Phân loại', type: 'select', options: [
        'Experiment Update',
        'Project Milestone',
        'Seminar & Event',
        'Partner Institution'
      ]
    },
    { name: 'date_or_spec', label: 'Thời gian / Phân nhóm đối tác', type: 'text', required: true },
    { name: 'summary', label: 'Tóm tắt / Thông tin liên hệ', type: 'text', required: true },
    { name: 'content', label: 'Nội dung chi tiết', type: 'textarea' }
  ]
};

// 100% Real, Existing Resources & Completed Works (WITHOUT `id` property)
const INITIAL_SEED_DB = {
  people: [
    {
      avatar_url: 'https://placehold.co/240x280/1e3d54/ffffff?text=Core+Leader+01',
      name: 'Thầy/Cô Dẫn dắt Nhóm nghiên cứu 01 (Co-Lead)',
      role_category: 'Core Leaders',
      title: 'Đồng Trưởng nhóm Nghiên cứu ANIE',
      academic_rank: 'PGS.TS. / TS. – Giảng viên cao cấp',
      research_focus: 'AI & Human-Centered Technologies, Visual Attention, Multimodal Behavioral Analysis, Inclusive Education',
      email: 'colead1.anie@university.edu.vn',
      bio: 'Dẫn dắt định hướng nghiên cứu khoa học công nghệ của ANIE Research Group, chủ trì nghiên cứu đa phương thức cho sàng lọc và can thiệp cá nhân hóa.'
    },
    {
      avatar_url: 'https://placehold.co/240x280/1e3d54/ffffff?text=Core+Leader+02',
      name: 'Thầy/Cô Dẫn dắt Nhóm nghiên cứu 02 (Co-Lead)',
      role_category: 'Core Leaders',
      title: 'Đồng Trưởng nhóm Nghiên cứu ANIE',
      academic_rank: 'TS. – Giảng viên chính',
      research_focus: 'Human-Computer Interaction (HCI), Eye-Tracking & Physiological Computing, Adaptive Learning Systems',
      email: 'colead2.anie@university.edu.vn',
      bio: 'Đồng dẫn dắt ANIE Research Group, điều phối thực nghiệm Eye-tracking/EEG/VR và kết nối liên ngành với Giáo dục đặc biệt & Tâm lý học lâm sàng.'
    },
    {
      avatar_url: 'https://placehold.co/240x280/0f766e/ffffff?text=Researcher+01',
      name: 'Nghiên cứu viên Tạo nguồn 01',
      role_category: 'Core Researchers',
      title: 'Core Researcher',
      academic_rank: 'ThS. / NCS',
      research_focus: 'Computer Vision, Scanpath/Gaze Representation, Synthetic Gaze & Data-Efficient Learning',
      email: 'researcher1.anie@university.edu.vn',
      bio: 'Phụ trách nhánh biểu diễn hành vi thị giác và giải quyết bài toán khan hiếm dữ liệu (data scarcity) cho Dyslexia & ASD.'
    },
    {
      avatar_url: 'https://placehold.co/240x280/0f766e/ffffff?text=Researcher+02',
      name: 'Nghiên cứu viên Tạo nguồn 02',
      role_category: 'Core Researchers',
      title: 'Core Researcher',
      academic_rank: 'ThS. / NCS',
      research_focus: 'Dyscalculia, Mathematical Eye-Tracking Stimuli, Personalized Learning & Adaptive Interfaces',
      email: 'researcher2.anie@university.edu.vn',
      bio: 'Phát triển hệ thống thu thập dữ liệu, thiết kế kích thích toán học phục vụ eye-tracking và nghiên cứu can thiệp kỹ năng Toán.'
    },
    {
      avatar_url: 'https://placehold.co/240x280/0f766e/ffffff?text=Researcher+03',
      name: 'Nghiên cứu viên Tạo nguồn 03',
      role_category: 'Core Researchers',
      title: 'Core Researcher',
      academic_rank: 'ThS. / Giảng viên tạo nguồn',
      research_focus: 'EEG + Eye Tracking Multimodal Fusion, Attention Detection & Handwriting Representation',
      email: 'researcher3.anie@university.edu.vn',
      bio: 'Điều phối nghiên cứu phát hiện sự chú ý (ADHD/Attention) và phân tích dữ liệu chữ viết tay học sinh tiểu học (Dysgraphia).'
    },
    {
      avatar_url: 'https://placehold.co/240x280/b45309/ffffff?text=Master+Y2-01',
      name: 'Học viên Cao học Năm 2 (01)',
      role_category: 'Master Students',
      title: 'Master Student',
      academic_rank: 'Cao học Năm 2',
      research_focus: 'Vietnamese Reading Eye-Tracking Pipeline & ReadMe Personalized Reading Support',
      email: 'master_y2_01@university.edu.vn',
      bio: 'Xây dựng pipeline trích xuất fixation/saccade, heatmap/scanpath và phát triển hệ thống ReadMe.'
    },
    {
      avatar_url: 'https://placehold.co/240x280/b45309/ffffff?text=Master+Y2-02',
      name: 'Học viên Cao học Năm 2 (02)',
      role_category: 'Master Students',
      title: 'Master Student',
      academic_rank: 'Cao học Năm 2',
      research_focus: 'ASD Visual Attention Analysis & VR Assistive System',
      email: 'master_y2_02@university.edu.vn',
      bio: 'Phân tích dữ liệu eye-tracking trên 55 trẻ (28 ASD, 27 đối chứng) và hoàn thiện phiên bản cơ bản hệ thống VR.'
    },
    {
      avatar_url: 'https://placehold.co/240x280/d97706/ffffff?text=04+Masters+Y1',
      name: 'Nhóm 04 Học viên Cao học Năm 1',
      role_category: 'Master Students',
      title: 'Master Students (Năm 1)',
      academic_rank: '04 Học viên Cao học',
      research_focus: 'Self-supervised Gaze Learning, Handwriting CV (Lớp 1–5), Multimodal EEG-Gaze & Adaptive HCI',
      email: 'masters_y1@university.edu.vn',
      bio: 'Triển khai các hướng nghiên cứu AI/CV cho hành vi thị giác, khai thác dữ liệu viết tay và bài toán giao thoa Attention.'
    },
    {
      avatar_url: 'https://placehold.co/240x280/047857/ffffff?text=~30+Undergrads',
      name: 'Khối ~30 Sinh viên Nghiên cứu (Năm 2, 3, 4)',
      role_category: 'Undergraduate Students',
      title: 'Undergraduate Research Assistants',
      academic_rank: 'Sinh viên Đại học',
      research_focus: 'Thu thập dữ liệu RAI, Xử lý dữ liệu viết tay, Phát triển ReadMe, CASD, VR & Pipeline AI',
      email: 'undergrad.anie@university.edu.vn',
      bio: 'Tham gia trực tiếp vào các đợt thực nghiệm tại trường tiểu học, phát triển phần mềm và huấn luyện mô hình.'
    },
    {
      avatar_url: 'https://placehold.co/240x280/3730a3/ffffff?text=Alliance+Partners',
      name: 'Chuyên gia Giáo dục Đặc biệt & Tâm lý Lâm sàng',
      role_category: 'Alliance Cooperatives',
      title: 'Đối tác Liên ngành',
      academic_rank: 'Chuyên gia GD Đặc biệt & Tâm lý học Lâm sàng',
      research_focus: 'Chuẩn hóa bài đánh giá, gán nhãn dữ liệu chuyên gia (Annotation) & đồng thiết kế học liệu',
      email: 'alliance.partners@anie.vn',
      bio: 'Phối hợp chặt chẽ cùng ANIE Research Group để đảm bảo tính chuẩn xác lâm sàng và sư phạm trong mọi thực nghiệm.'
    }
  ],
  publications: [
    {
      title: 'Systematic Review về các nghiên cứu Eye Tracking liên quan đến chứng khó đọc (Dyslexia)',
      pub_type: 'Systematic Review',
      domain: 'Dyslexia / Reading',
      year: 'Đã hoàn thành',
      authors: 'ANIE Research Group'
    },
    {
      title: 'Nghiên cứu tổng quan 01 & 02 về Dyscalculia (Physiological data, Eye tracking, AI, Technology-assisted intervention, Personalized learning)',
      pub_type: 'Systematic Review',
      domain: 'Dyscalculia / Mathematics',
      year: 'Đã hoàn thành',
      authors: 'ANIE Research Group'
    },
    {
      title: 'Các nghiên cứu tổng quan về Eye Tracking và ADHD & Thực nghiệm kết hợp EEG + Eye Tracking cho Attention Detection',
      pub_type: 'Systematic Review',
      domain: 'ADHD / Attention',
      year: 'Đã hoàn thành',
      authors: 'ANIE Research Group'
    },
    {
      title: 'Nghiên cứu đặc trưng hành vi thị giác trong quá trình đọc tiếng Việt & Synthetic Gaze cho bài toán Data Scarcity',
      pub_type: 'Research Study',
      domain: 'Dyslexia / AI & CV',
      year: 'Đang triển khai',
      authors: 'ANIE Research Group'
    }
  ],
  demos_products: [
    {
      thumbnail_url: 'https://placehold.co/480x270/1e3d54/ffffff?text=ReadMe+System',
      video_url: '',
      name: 'ReadMe – Personalized Reading Support System',
      target_condition: 'Dyslexia / Trẻ gặp khó khăn về Đọc',
      phase: 'Both',
      tech_stack: 'Adaptive UI/HCI, Gaze Analytics Integration, Behavioral Logging',
      status: 'Nguyên mẫu hoạt động & đang thu thập dữ liệu',
      project_status: 'Thử nghiệm / Pilot',
      description: 'Hệ thống hỗ trợ đọc cá nhân hóa cho học sinh tiểu học, tích hợp tùy biến trình bày văn bản và ghi nhận hành vi tương tác phục vụ huấn luyện AI.'
    },
    {
      thumbnail_url: 'https://placehold.co/480x270/0f766e/ffffff?text=Eye-Tracking+Suite',
      video_url: '',
      name: 'Vietnamese Eye-Tracking & Scanpath Analysis Suite',
      target_condition: 'Dyslexia, Dyscalculia, ADHD & ASD',
      phase: 'Screening',
      tech_stack: 'Python, Computer Vision, Fixation/Saccade Extractor, Heatmap/Scanpath',
      status: 'Hoàn thiện & đang vận hành thực nghiệm',
      project_status: 'Đang triển khai',
      description: 'Hệ thống phần mềm đồng bộ thiết kế kích thích đọc/toán tiếng Việt, thu thập chuyển động mắt, vẽ heatmap và phân tích scanpath.'
    },
    {
      thumbnail_url: 'https://placehold.co/480x270/3730a3/ffffff?text=VR+for+ASD',
      video_url: '',
      name: 'Hệ thống Thực tế ảo (VR) Hỗ trợ Trẻ ASD',
      target_condition: 'Trẻ Rối loạn Phổ Tự kỷ (ASD)',
      phase: 'Intervention',
      tech_stack: 'Virtual Reality (VR), 3D Interactive Scenarios, Behavioral Tracking',
      status: 'Phiên bản cơ bản đã tương đối hoàn chỉnh',
      project_status: 'Đang triển khai',
      description: 'Môi trường thực tế ảo kiểm soát mức độ kích thích giác quan giúp trẻ ASD rèn luyện chú ý thị giác và kỹ năng tương tác xã hội.'
    },
    {
      thumbnail_url: 'https://placehold.co/480x270/0e7490/ffffff?text=CASD+Tool',
      video_url: '',
      name: 'Hệ thống CASD',
      target_condition: 'Trẻ Rối loạn Phổ Tự kỷ (ASD)',
      phase: 'Screening',
      tech_stack: 'Clinical Assessment Software, Visual Attention Analytics',
      status: 'Đang vận hành trong nghiên cứu ASD',
      project_status: 'Đang triển khai',
      description: 'Công cụ phần mềm đánh giá hành vi thị giác và phối hợp dữ liệu thực nghiệm eye-tracking trên nhóm trẻ từ 3–7 tuổi.'
    },
    {
      thumbnail_url: 'https://placehold.co/480x270/b45309/ffffff?text=Math+Eye-Tracking',
      video_url: '',
      name: 'Math Eye-Tracking & Stimuli Acquisition Platform',
      target_condition: 'Dyscalculia / Khó khăn về Toán',
      phase: 'Screening',
      tech_stack: 'Math Stimuli Engine, Eye-Tracking & Physiological Sync',
      status: 'Đang vận hành thu thập dữ liệu RAI',
      project_status: 'Đang triển khai',
      description: 'Hệ thống phần mềm và bộ kích thích toán học chuyên biệt phục vụ thu thập dữ liệu eye-tracking và tín hiệu sinh lý học.'
    }
  ],
  news_collaboration: [
    {
      cover_url: 'https://placehold.co/480x270/1e3d54/ffffff?text=RAI+Data+Collection',
      title: 'Tiếp tục mở rộng thu thập dữ liệu đa miền trong Dự án Responsible AI (RAI)',
      entry_type: 'Experiment Update',
      date_or_spec: 'Đang diễn ra',
      summary: 'Mở rộng tập mẫu thực nghiệm cho Dyslexia (Reading), Dyscalculia (Math) và ASD theo chuẩn đạo đức nghiên cứu.',
      content: 'Nhóm nghiên cứu ANIE phối hợp cùng các chuyên gia và trường tiểu học tiếp tục mở rộng thu thập dữ liệu chuyển động mắt và tương tác học tập cho dự án Responsible AI (RAI).'
    },
    {
      cover_url: 'https://placehold.co/480x270/0f766e/ffffff?text=ASD+55+Children+Study',
      title: 'Hoàn thành thực nghiệm Eye-Tracking trên 55 trẻ (3–7 tuổi) và phiên bản cơ bản hệ thống VR cho ASD',
      entry_type: 'Project Milestone',
      date_or_spec: 'Cột mốc hoàn thành',
      summary: 'Thu thập và phân tích dữ liệu trên 28 trẻ ASD cùng 27 trẻ đối chứng, song song hoàn thiện bản cơ bản hệ thống VR và CASD.',
      content: 'Dữ liệu thực nghiệm trên 55 trẻ độ tuổi 3–7 tạo nền tảng quan trọng cho nghiên cứu biểu diễn ánh nhìn (gaze representation) và đánh giá hiệu quả tương tác trong môi trường VR.'
    },
    {
      cover_url: 'https://placehold.co/480x270/b45309/ffffff?text=Handwriting+Grades+1-5',
      title: 'Hoàn tất gán nhãn chuyên gia cho bộ dữ liệu chữ viết tay học sinh Tiểu học (Lớp 1 – Lớp 5)',
      entry_type: 'Project Milestone',
      date_or_spec: 'Cột mốc dữ liệu',
      summary: 'Hoàn thiện 300–400 mẫu viết tay mỗi khối lớp (~1.500–2.000 bản, 1–4 dòng/bản) có đầy đủ annotation lâm sàng/sư phạm.',
      content: 'Bộ dữ liệu chữ viết tay tiểu học tiếng Việt đã sẵn sàng phục vụ nghiên cứu Computer Vision (handwriting representation) và phát triển công cụ hỗ trợ sàng lọc Dysgraphia.'
    },
    {
      cover_url: '',
      title: 'Mạng lưới Trường Tiểu học & Trung tâm Hỗ trợ Phát triển Giáo dục Hòa nhập',
      entry_type: 'Partner Institution',
      date_or_spec: 'Đơn vị Phối hợp Thực nghiệm',
      summary: 'Phối hợp triển khai thực nghiệm đọc tiếng Việt (pilot lớp 2), viết tay tiểu học (lớp 1–5) và dự án RAI.',
      content: 'Đồng hành cùng ANIE Research Group trong quá trình thiết kế thực nghiệm thân thiện với trẻ em, thu thập dữ liệu chuẩn hóa và đánh giá thử nghiệm nguyên mẫu ReadMe.'
    },
    {
      cover_url: '',
      title: 'Trung tâm Giáo dục Đặc biệt, Chuyên gia Tâm lý Lâm sàng & Mạng lưới Gia đình',
      entry_type: 'Partner Institution',
      date_or_spec: 'Đối tác Chuyên môn & Thử nghiệm',
      summary: 'Cố vấn lâm sàng, gán nhãn chuyên gia (expert annotation) và phối hợp thử nghiệm CASD & hệ thống VR.',
      content: 'Hỗ trợ chuẩn hóa quy trình đánh giá, đảm bảo tính khoa học, an toàn cảm giác cho trẻ ASD/ADHD và tiếp nhận thử nghiệm các công cụ hỗ trợ cá nhân hóa.'
    }
  ]
};

let TABLE_SCHEMAS = {};
let db = {};
let currentCMSTable = 'people';
let editingRecordIndex = null;
let editingTable = null;
let editingSchemaColKey = null;
let isMemberAuthenticated = false;
let currentPortalMode = 'public';
let isServerConnected = false;

// ==========================================
// HIGH-CAPACITY INDEXEDDB ENGINE (SOLVES LOCALSTORAGE 5MB QUOTA LIMIT FOR VIDEOS)
// ==========================================
const IDB_NAME = 'anie_portal_high_capacity_db';
const IDB_VERSION = 1;
const IDB_STORE = 'kv_store';
const inMemoryMediaMap = {};

function openAnieIDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      return reject(new Error('IndexedDB not supported'));
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = (evt) => {
      const idb = evt.target.result;
      if (!idb.objectStoreNames.contains(IDB_STORE)) {
        idb.createObjectStore(IDB_STORE);
      }
    };
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbSetItem(key, val, timeoutMs = 6000) {
  try {
    const idb = await openAnieIDB();
    return await Promise.race([
      new Promise((resolve, reject) => {
        const tx = idb.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(val, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error('IndexedDB aborted'));
      }),
      new Promise((resolve) => setTimeout(() => resolve(false), timeoutMs))
    ]);
  } catch (err) {
    return false;
  }
}

async function idbGetItem(key) {
  try {
    const idb = await openAnieIDB();
    return await new Promise((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result !== undefined ? req.result : null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    return null;
  }
}

// Hydrate any idb://media_... references into fast Blob Object URLs for playback
async function hydrateMediaReferencesInDB() {
  for (const tbl of Object.keys(db)) {
    if (!Array.isArray(db[tbl])) continue;
    for (const row of db[tbl]) {
      if (!row || typeof row !== 'object') continue;
      for (const k of Object.keys(row)) {
        const v = row[k];
        if (typeof v === 'string' && v.startsWith('idb://') && !inMemoryMediaMap[v]) {
          const blobOrData = await idbGetItem(v);
          if (blobOrData instanceof Blob) {
            inMemoryMediaMap[v] = URL.createObjectURL(blobOrData);
          } else if (typeof blobOrData === 'string') {
            inMemoryMediaMap[v] = blobOrData;
          }
        }
      }
      if (Array.isArray(row.extra_videos)) {
        for (const vid of row.extra_videos) {
          if (vid && typeof vid.url === 'string' && vid.url.startsWith('idb://') && !inMemoryMediaMap[vid.url]) {
            const blobOrData = await idbGetItem(vid.url);
            if (blobOrData instanceof Blob) {
              inMemoryMediaMap[vid.url] = URL.createObjectURL(blobOrData);
            } else if (typeof blobOrData === 'string') {
              inMemoryMediaMap[vid.url] = blobOrData;
            }
          }
        }
      }
    }
  }
}

// Safe localStorage setter that never throws QuotaExceededError
function safeLocalStorageSet(key, valueStr) {
  try {
    localStorage.setItem(key, valueStr);
    return true;
  } catch (quotaErr) {
    console.warn(`[INFO] Dữ liệu vượt giới hạn 5MB của localStorage (${key}), hệ thống tự động lưu vào IndexedDB dung lượng cao.`);
    return false;
  }
}

// Sanitize all schemas and records to completely strip any `id` field
function stripIdFromAllTables() {
  Object.keys(TABLE_SCHEMAS).forEach(tbl => {
    if (Array.isArray(TABLE_SCHEMAS[tbl])) {
      TABLE_SCHEMAS[tbl] = TABLE_SCHEMAS[tbl]
        .filter(col => col && col.name && col.name.toLowerCase() !== 'id')
        .map(col => ({ ...col, core: false }));
    }
  });

  Object.keys(db).forEach(tbl => {
    if (Array.isArray(db[tbl])) {
      db[tbl].forEach(row => {
        if (row && typeof row === 'object') {
          delete row.id;
          delete row.ID;
        }
      });
    }
  });
}

// Ensure all 5 required tables & schemas exist (auto-migrates from legacy server tables if present)
function ensureRequiredTablesExist() {
  let migrated = false;

  Object.keys(DEFAULT_TABLE_SCHEMAS).forEach(tbl => {
    if (!Array.isArray(TABLE_SCHEMAS[tbl]) || TABLE_SCHEMAS[tbl].length === 0) {
      TABLE_SCHEMAS[tbl] = JSON.parse(JSON.stringify(DEFAULT_TABLE_SCHEMAS[tbl]));
      migrated = true;
    }
  });

  // Ensure demos_products has clean video_url column
  if (Array.isArray(TABLE_SCHEMAS.demos_products)) {
    const existingVidCol = TABLE_SCHEMAS.demos_products.find(c => c.name === 'video_url');
    if (!existingVidCol) {
      TABLE_SCHEMAS.demos_products.splice(1, 0, {
        name: 'video_url',
        label: 'Video Demo',
        type: 'video',
        core: false
      });
      migrated = true;
    } else if (existingVidCol.label === 'Video Demo (YouTube / MP4 / Tải file - Tùy chọn)') {
      existingVidCol.label = 'Video Demo';
      migrated = true;
    }
  }

  // Demo → Projects: add progress / resource columns once (keyed on `project_status`,
  // so columns a member later deletes in the CMS are not re-added).
  const projSchema = TABLE_SCHEMAS.demos_products;
  if (Array.isArray(projSchema) && !projSchema.some(c => c.name === 'project_status')) {
    DEFAULT_TABLE_SCHEMAS.demos_products
      .filter(def => PROJECT_EXTRA_COLUMN_NAMES.includes(def.name) && !projSchema.some(c => c.name === def.name))
      .forEach(def => {
        const descIdx = projSchema.findIndex(c => c.name === 'description');
        projSchema.splice(descIdx === -1 ? projSchema.length : descIdx, 0, JSON.parse(JSON.stringify(def)));
      });
    const relabel = { name: 'Tên dự án con', thumbnail_url: 'Ảnh minh họa dự án (Tùy chọn)', status: 'Kết quả / Mức độ hoàn thiện hiện tại', description: 'Mô tả dự án & kết quả' }; // split by the migration below
    projSchema.forEach(c => { if (relabel[c.name]) c.label = relabel[c.name]; });
    migrated = true;
  }

  // Publications: type becomes multi-select, add venue, drop the status column
  // (only published papers are listed). Runs once: keyed on the type column still being 'select'.
  const pubSchema = TABLE_SCHEMAS.publications;
  const pubTypeCol = getPubTypeColumn();
  if (Array.isArray(pubSchema) && pubTypeCol && pubTypeCol.type === 'select') {
    const oldOptions = (pubTypeCol.options || []).map(o => PUB_TYPE_RENAMES[o] || o);
    pubTypeCol.type = 'multiselect';
    pubTypeCol.label = 'Loại công bố';
    pubTypeCol.options = [...new Set([...PUB_TYPE_OPTIONS, ...oldOptions])];
    (db.publications || []).forEach(row => {
      if (row && row[pubTypeCol.name] !== undefined) {
        row[pubTypeCol.name] = splitMultiValue(row[pubTypeCol.name]).map(v => PUB_TYPE_RENAMES[v] || v).join(', ');
      }
    });
    const statusIdx = pubSchema.findIndex(c => c.name === 'status');
    if (statusIdx !== -1) pubSchema.splice(statusIdx, 1);
    const yearCol = pubSchema.find(c => c.name === 'year');
    if (yearCol && /trạng thái/i.test(yearCol.label || '')) yearCol.label = 'Năm công bố';
    if (!pubSchema.some(c => c.name === PUB_VENUE_COLUMN.name)) {
      pubSchema.splice(pubSchema.indexOf(pubTypeCol) + 1, 0, { ...PUB_VENUE_COLUMN });
    }
    migrated = true;
  }

  // Projects: "Mô tả dự án & kết quả" → "Mô tả dự án" + a separate "Kết quả" field.
  // Existing text stays in "Mô tả dự án"; results are entered separately in the CMS.
  if (Array.isArray(projSchema)) {
    const descCol = projSchema.find(c => c.name === 'description');
    if (descCol && descCol.label === 'Mô tả dự án & kết quả') {
      descCol.label = 'Mô tả dự án';
      if (!projSchema.some(c => c.name === 'results')) {
        projSchema.splice(projSchema.indexOf(descCol) + 1, 0, { name: 'results', label: 'Kết quả', type: 'textarea', core: false });
      }
      const stageCol = projSchema.find(c => c.name === 'status');
      if (stageCol && stageCol.label === 'Kết quả / Mức độ hoàn thiện hiện tại') stageCol.label = 'Mức độ hoàn thiện hiện tại';
      migrated = true;
    }
  }

  // Publications: "Lĩnh vực" becomes keyword tags (values stay "A, B" strings). Marked so a later manual
  // change back to TEXT in the schema editor is respected.
  const domainCol = (TABLE_SCHEMAS.publications || []).find(c => c.name === 'domain');
  if (domainCol && domainCol.type === 'text' && !domainCol.tagsMigrated) {
    domainCol.type = 'tags';
    domainCol.tagsMigrated = true;
    migrated = true;
  }

  // Team: "Phân loại vai trò" → "Vai trò" (the job title is shown merged into it)
  const peopleSchema = TABLE_SCHEMAS.people;
  if (Array.isArray(peopleSchema)) {
    const roleCol = peopleSchema.find(c => c.name === 'role_category');
    if (roleCol && ['Phân loại vai trò', 'Phân nhóm (Role Category)'].includes(roleCol.label)) { roleCol.label = 'Vai trò'; migrated = true; }
    const titleCol = peopleSchema.find(c => c.name === 'title');
    if (titleCol && ['Chức danh', 'Vị trí / Vai trò'].includes(titleCol.label)) { titleCol.label = 'Chức danh (mô tả vai trò)'; migrated = true; }
  }

  // Migrate or initialize missing data arrays
  if (!Array.isArray(db.demos_products)) {
    if (Array.isArray(db.products) && db.products.length > 0) {
      db.demos_products = db.products.map(p => ({
        thumbnail_url: p.thumbnail_url || '',
        video_url: p.video_url || '',
        ...p
      }));
    } else {
      db.demos_products = JSON.parse(JSON.stringify(INITIAL_SEED_DB.demos_products));
    }
    migrated = true;
  }

  if (!Array.isArray(db.news_collaboration)) {
    db.news_collaboration = JSON.parse(JSON.stringify(INITIAL_SEED_DB.news_collaboration));
    if (Array.isArray(db.resources_networking)) {
      const legacyPartners = db.resources_networking.filter(r => r && r.resource_type === 'Partner Institution');
      legacyPartners.forEach(lp => {
        const exists = db.news_collaboration.some(n => n.title === lp.item_name);
        if (!exists && lp.item_name) {
          db.news_collaboration.push({
            cover_url: '',
            title: lp.item_name,
            entry_type: 'Partner Institution',
            date_or_spec: lp.specifications || 'Đơn vị Phối hợp',
            summary: lp.scale_info || '',
            content: lp.notes || ''
          });
        }
      });
    }
    migrated = true;
  }

  Object.keys(DEFAULT_TABLE_SCHEMAS).forEach(tbl => {
    if (!Array.isArray(db[tbl])) {
      db[tbl] = JSON.parse(JSON.stringify(INITIAL_SEED_DB[tbl] || []));
      migrated = true;
    }
  });

  return migrated;
}

// ==========================================
// SERVER API SYNC + INDEXEDDB + LOCALSTORAGE FALLBACK
// ==========================================
// What the server holds, as last read or saved: the JSON of each table / schema and each table's revision.
// A save sends only the tables that differ from it, together with the revision the change is based on; the server
// refuses (HTTP 409) to overwrite a table that someone else changed in the meantime.
let serverRevs = {};
let serverDataJson = {};
let serverSchemaJson = {};
function jsonByKey(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) out[k] = JSON.stringify(v);
  return out;
}

async function loadFromServer() {
  try {
    const res = await fetch(`${API_BASE}/api/data`);
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      throw new Error('Server JSON API not reachable');
    }
    const json = await res.json();
    if (json.success && json.data && json.schemas) {
      serverDataJson = jsonByKey(json.data); // before the migrations below change anything
      serverSchemaJson = jsonByKey(json.schemas);
      serverRevs = json.revs || {};
      db = json.data;
      TABLE_SCHEMAS = json.schemas;
      siteSettings = json.settings || {};
      const migrated = ensureRequiredTablesExist();
      stripIdFromAllTables();
      await hydrateMediaReferencesInDB();
      isServerConnected = true;
      updateServerSyncBadge(true);
      if (migrated) {
        commitToServer(); // queued (not awaited): loadFromServer also runs inside a save, after a conflict
      }
      return true;
    }
    throw new Error('Invalid server response');
  } catch (e) {
    isServerConnected = false;
    updateServerSyncBadge(false);
    try {
      const idbDb = await idbGetItem(DB_STORAGE_KEY);
      const idbSchema = await idbGetItem(SCHEMA_STORAGE_KEY);
      const rawDb = localStorage.getItem(DB_STORAGE_KEY);
      const rawSchema = localStorage.getItem(SCHEMA_STORAGE_KEY);

      db = idbDb ? idbDb : (rawDb ? JSON.parse(rawDb) : JSON.parse(JSON.stringify(INITIAL_SEED_DB)));
      TABLE_SCHEMAS = idbSchema ? idbSchema : (rawSchema ? JSON.parse(rawSchema) : JSON.parse(JSON.stringify(DEFAULT_TABLE_SCHEMAS)));
    } catch (err) {
      db = JSON.parse(JSON.stringify(INITIAL_SEED_DB));
      TABLE_SCHEMAS = JSON.parse(JSON.stringify(DEFAULT_TABLE_SCHEMAS));
    }
    ensureRequiredTablesExist();
    stripIdFromAllTables();
    await hydrateMediaReferencesInDB();
    return false;
  }
}

function updateServerSyncBadge(connected) {
  const badge = document.getElementById('serverSyncBadge');
  if (!badge) return;
  if (connected) {
    badge.textContent = 'Server API Connected';
    badge.className = 'px-2 py-0.5 rounded bg-teal-500/20 text-teal-300 border border-teal-500/40 text-[10px] font-mono';
  } else {
    badge.textContent = 'IndexedDB High-Capacity Sync';
    badge.className = 'px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-mono';
  }
}

// Saves run one after another: each one is based on the revisions returned by the previous one.
let commitQueue = Promise.resolve();
function commitToServer() {
  commitQueue = commitQueue.then(() => saveEverything().catch(err => console.error('[save]', err)));
  return commitQueue;
}

async function saveEverything() {
  stripIdFromAllTables();
  await hydrateMediaReferencesInDB();

  // Always store in high-capacity IndexedDB (supports large videos & datasets)
  await idbSetItem(DB_STORAGE_KEY, db);
  await idbSetItem(SCHEMA_STORAGE_KEY, TABLE_SCHEMAS);

  // Also attempt localStorage sync safely without throwing QuotaExceededError
  safeLocalStorageSet(DB_STORAGE_KEY, JSON.stringify(db));
  safeLocalStorageSet(SCHEMA_STORAGE_KEY, JSON.stringify(TABLE_SCHEMAS));

  if (isServerConnected && getAuthToken()) {
    try {
      if (await pushChangesToServer() === 'conflict') return; // data was reloaded and re-rendered
    } catch (e) {
      isServerConnected = false;
      updateServerSyncBadge(false);
    }
  }
  renderAllSections();
  renderCMSTable();
  renderCMSTableCountCards();
}

// Sends the tables and schemas that changed since the last load/save. Returns 'ok', 'conflict' or 'error'.
async function pushChangesToServer() {
  const changed = (current, saved) => {
    const tables = {}, json = {};
    for (const [name, value] of Object.entries(current)) {
      const j = JSON.stringify(value);
      if (saved[name] !== j) { tables[name] = value; json[name] = j; }
    }
    return { tables, json, any: Object.keys(tables).length > 0 };
  };
  const send = (path, body) => fetch(`${API_BASE}${path}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  }).then(async res => ({ res, result: await res.json().catch(() => ({})) }));

  const data = changed(db, serverDataJson);
  if (data.any) {
    const { res, result } = await send('/api/data', { data: data.tables, revs: serverRevs });
    if (res.status === 409) {
      await reloadAfterConflict(result.conflicts || Object.keys(data.tables));
      return 'conflict';
    }
    if (!res.ok) return reportSaveFailure(res.status, result.error);
    Object.assign(serverDataJson, data.json);
    Object.assign(serverRevs, result.revs || {});
  }
  const schemas = changed(TABLE_SCHEMAS, serverSchemaJson);
  if (schemas.any) {
    const { res, result } = await send('/api/schemas', { schemas: schemas.tables });
    if (!res.ok) return reportSaveFailure(res.status, result.error);
    Object.assign(serverSchemaJson, schemas.json);
  }
  return 'ok';
}

function reportSaveFailure(status, error) {
  // 401: the fetch wrapper already reports the expired session (anie-auth-expired)
  if (status !== 401) {
    alert(`Không lưu được lên server: ${error || 'HTTP ' + status}.\nThay đổi hiện chỉ nằm trên trình duyệt này; hệ thống sẽ gửi lại ở lần lưu tiếp theo.`);
  }
  return 'error';
}

// Someone else saved one of these tables after we read it: keep their version, reload, and tell the editor.
async function reloadAfterConflict(tables) {
  alert(`Không lưu được: bảng ${tables.join(', ')} vừa được người khác sửa trên server.\n\n` +
    'Trang sẽ tải lại dữ liệu mới nhất. Thay đổi vừa rồi của bạn CHƯA được lưu, vui lòng làm lại.');
  const detail = document.getElementById('itemDetailModal');
  if (detail && !detail.classList.contains('hidden')) closeItemDetailModal();
  await loadFromServer();
  const schemaModal = document.getElementById('schemaModal');
  if (schemaModal && !schemaModal.classList.contains('hidden')) renderSchemaFieldsList();
  renderAllSections();
  renderCMSTable();
  renderCMSTableCountCards();
}

function commitDatabase() {
  commitToServer();
}

function commitSchemas() {
  commitToServer();
}

// ==========================================
// HELPERS: VIDEO PLAYER (YOUTUBE CLICK-TO-PLAY, VIMEO, DRIVE, IDB, MP4) & CUSTOM FIELDS
// ==========================================
function activateYouTubeIframe(containerEl, videoId) {
  if (!containerEl || !videoId) return;
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;

  const isFileOrNullOrigin =
    window.location.protocol === 'file:' ||
    window.location.origin === 'null' ||
    !window.location.origin ||
    window.location.href.startsWith('about:') ||
    window.location.href.startsWith('blob:');

  if (isFileOrNullOrigin) {
    window.open(watchUrl, '_blank', 'noopener,noreferrer');
    return;
  }

  const embedSrc = `https://www.youtube.com/embed/${videoId}?autoplay=1&rel=0`;
  containerEl.innerHTML = `
    <iframe
      width="100%"
      height="100%"
      src="${embedSrc}"
      title="YouTube video player"
      frameborder="0"
      referrerpolicy="strict-origin-when-cross-origin"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
      allowfullscreen
      class="w-full h-full border-0">
    </iframe>
  `;
}

function renderVideoPlayerHTML(videoUrl, extraClasses = 'w-full aspect-video rounded-xl bg-slate-950 overflow-hidden shadow-sm') {
  if (!videoUrl || typeof videoUrl !== 'string') return '';
  let trimmed = videoUrl.trim();
  if (!trimmed) return '';

  // Resolve idb:// reference to its hydrated Blob URL if stored in IndexedDB
  if (trimmed.startsWith('idb://')) {
    if (inMemoryMediaMap[trimmed]) {
      trimmed = inMemoryMediaMap[trimmed];
    } else {
      idbGetItem(trimmed).then(blob => {
        if (blob instanceof Blob) {
          inMemoryMediaMap[trimmed] = URL.createObjectURL(blob);
          renderAllSections();
        }
      });
      return `<div class="${extraClasses} flex items-center justify-center text-white text-xs">${tr('Loading video…', 'Đang nạp video từ bộ nhớ...')}</div>`;
    }
  }

  // Detect YouTube URL (watch?v=, youtu.be/, embed/, shorts/, live/)
  const ytMatch = trimmed.match(/(?:youtube(?:-nocookie)?\.com\/(?:[^\/\n\s]+\/\S+\/|(?:v|e(?:mbed)?|shorts|live)\/|\S*?[?&]v=)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (ytMatch && ytMatch[1]) {
    const videoId = ytMatch[1];
    const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const thumbHq = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    return `
      <div class="${extraClasses} relative group select-none" onclick="event.stopPropagation()">
        <div class="w-full h-full relative cursor-pointer" onclick="activateYouTubeIframe(this.parentElement, '${videoId}')">
          <img src="${thumbHq}" alt="YouTube Video Thumbnail" referrerpolicy="no-referrer" class="w-full h-full object-cover opacity-95 group-hover:scale-105 group-hover:opacity-100 transition duration-300" onerror="this.src='https://placehold.co/640x360/0f172a/ffffff?text=YouTube+Video'" />
          <div class="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-900/20 to-transparent flex flex-col items-center justify-center p-3">
            <div class="w-16 h-11 rounded-2xl bg-red-600 group-hover:bg-red-500 text-white flex items-center justify-center shadow-xl transition transform group-hover:scale-110">
              <svg class="w-7 h-7 fill-current ml-0.5" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
            </div>
            <span class="mt-2.5 px-3 py-1 rounded-full bg-slate-900/90 text-white text-[11px] font-bold border border-white/20 shadow">
              ▶ ${tr('Play YouTube video', 'Phát Video YouTube')}
            </span>
          </div>
        </div>
        <div class="absolute bottom-2 left-2 right-2 z-10 flex items-center justify-between pointer-events-none">
          <span class="px-2 py-0.5 rounded bg-black/70 text-white/90 text-[10px] font-medium">YouTube</span>
          <a href="${watchUrl}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()"
            class="pointer-events-auto px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-500 text-white text-[10px] font-bold flex items-center gap-1 shadow transition">
            <span>${tr('Watch on YouTube ↗', 'Xem trực tiếp trên YouTube ↗')}</span>
          </a>
        </div>
      </div>
    `;
  }

  // Detect Vimeo URL
  const vimeoMatch = trimmed.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vimeoMatch && vimeoMatch[1]) {
    return `
      <div class="${extraClasses}" onclick="event.stopPropagation()">
        <iframe src="https://player.vimeo.com/video/${vimeoMatch[1]}" class="w-full h-full border-0" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>
      </div>
    `;
  }

  // Detect Google Drive file preview link
  const driveMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (driveMatch && driveMatch[1]) {
    // Absolute-fill iframe inside a fixed 16:9 box so Drive's player always fits the card
    const driveId = driveMatch[1];
    return `
      <div class="space-y-1.5 w-full" onclick="event.stopPropagation()">
        <div class="${extraClasses} relative">
          <iframe src="https://drive.google.com/file/d/${driveId}/preview" title="Google Drive video" loading="lazy"
                  class="absolute inset-0 w-full h-full border-0" scrolling="no"
                  allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>
        </div>
        <div class="flex items-center justify-between text-[10px] font-semibold text-slate-500 px-0.5">
          <span>Google Drive</span>
          <a href="https://drive.google.com/file/d/${driveId}/view" target="_blank" rel="noopener noreferrer"
             class="text-[#1e3d54] hover:text-teal-700 hover:underline">Mở trong Drive ↗</a>
        </div>
      </div>
    `;
  }

  // Direct video file (.mp4, .webm, .ogg, .mov, uploaded data:video/..., blob:..., or server /uploads/...)
  const resolvedSrc = (trimmed.startsWith('http') || trimmed.startsWith('data:') || trimmed.startsWith('blob:'))
    ? trimmed
    : `${API_BASE}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;

  // HLS stream (.m3u8) → played through hls.js (native on Safari)
  if (/\.m3u8(\?|#|$)/i.test(resolvedSrc)) {
    return `
      <div class="${extraClasses} flex items-center justify-center" onclick="event.stopPropagation()">
        <video data-hls-src="${escapeHtml(resolvedSrc)}" controls preload="metadata" playsinline class="w-full h-full object-contain bg-black"></video>
      </div>
    `;
  }

  return `
    <div class="${extraClasses} flex items-center justify-center" onclick="event.stopPropagation()">
      <video src="${escapeHtml(resolvedSrc)}" controls preload="metadata" playsinline class="w-full h-full object-contain bg-black"></video>
    </div>
  `;
}

// Attach hls.js to every <video data-hls-src> that appears in the DOM (renders use innerHTML)
function initHlsVideos(root = document) {
  root.querySelectorAll('video[data-hls-src]:not([data-hls-ready])').forEach(video => {
    video.setAttribute('data-hls-ready', '1');
    const src = video.getAttribute('data-hls-src');
    if (window.Hls && Hls.isSupported()) {
      const hls = new Hls();
      hls.loadSource(src);
      hls.attachMedia(video);
      video._hls = hls;
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src;
    }
  });
}
new MutationObserver(() => initHlsVideos()).observe(document.documentElement, { childList: true, subtree: true });
document.addEventListener('DOMContentLoaded', () => initHlsVideos());

function renderInlineExtraVideosOnCard(record) {
  const extraVideos = Array.isArray(record.extra_videos) ? record.extra_videos : [];
  if (extraVideos.length === 0) return '';
  const firstVid = extraVideos[0];
  return `
    <div class="mt-3 pt-2.5 border-t border-slate-200/80 space-y-1.5" onclick="event.stopPropagation()">
      <div class="flex items-center justify-between text-[11px]">
        <span class="font-bold text-rose-700 flex items-center gap-1">
          <span>🎬 ${escapeHtml(firstVid.caption || 'Video Demo')}</span>
        </span>
        ${extraVideos.length > 1 ? `<span class="px-1.5 py-0.5 rounded bg-rose-50 text-rose-800 font-semibold text-[10px]">+${extraVideos.length - 1} video khác</span>` : ''}
      </div>
      ${renderVideoPlayerHTML(firstVid.url, 'w-full aspect-video rounded-lg bg-slate-950 overflow-hidden border border-slate-200 shadow-sm')}
    </div>
  `;
}

// Multi-select values are stored as one string "A, B" so tables, search and Excel export keep working.
function splitMultiValue(val) {
  if (Array.isArray(val)) return val.map(v => String(v).trim()).filter(Boolean);
  if (val === undefined || val === null) return [];
  return String(val).split(',').map(v => v.trim()).filter(Boolean);
}

const TAG_CHIP_CLASS = 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-teal-50 text-teal-800 border border-teal-200';
function renderTagChips(val, cls = TAG_CHIP_CLASS) {
  return splitMultiValue(val).map(t => `<span class="${cls}">${escapeHtml(t)}</span>`).join('');
}

function hasOptionList(type) {
  return type === 'select' || type === 'multiselect';
}

// Older databases name the publication type column `type`, newer ones `pub_type`.
function getPubTypeColumn() {
  const schema = TABLE_SCHEMAS.publications || [];
  return schema.find(c => c.name === 'pub_type') || schema.find(c => c.name === 'type' && hasOptionList(c.type)) || null;
}

function renderCustomFieldsHTML(tableName, record, coreFieldNames) {
  const schema = TABLE_SCHEMAS[tableName] || [];
  const customCols = schema.filter(col => !coreFieldNames.includes(col.name) && record[col.name] !== undefined && record[col.name] !== '');
  if (customCols.length === 0) return '';

  return `
    <div class="mt-2.5 pt-2 border-t border-dashed border-slate-200 space-y-1.5 text-xs">
      ${customCols.map(col => {
        const val = record[col.name];
        const label = escapeHtml(fieldLabel(tableName, col));
        if (col.type === 'image') {
          return `
            <div>
              <span class="font-bold text-slate-700 block mb-1">${label}:</span>
              <div class="inline-flex rounded-lg border border-slate-200 bg-white overflow-hidden shadow-sm">
                <img src="${escapeHtml(val)}" alt="${label}" class="w-auto h-auto max-w-[220px] max-h-32 object-contain block" onerror="this.src='https://placehold.co/200x140/e2e8f0/475569?text=No+Image'" />
              </div>
            </div>
          `;
        }
        if (col.type === 'video') {
          return `
            <div class="space-y-1" onclick="event.stopPropagation()">
              <span class="font-bold text-rose-800 block">🎬 ${label}:</span>
              ${renderVideoPlayerHTML(val)}
            </div>
          `;
        }
        if (col.type === 'url') {
          return `<div><strong class="text-slate-800">${label}:</strong> <a href="${escapeHtml(safeHref(val))}" target="_blank" rel="noopener" onclick="event.stopPropagation()" class="text-indigo-700 underline break-all">${escapeHtml(val)}</a></div>`;
        }
        return `<div><strong class="text-slate-800">${label}:</strong> <span class="text-slate-600">${escapeHtml(val)}</span></div>`;
      }).join('')}
    </div>
  `;
}

// ==========================================
// CONTACT INFO (stored in cms_settings under `contact_info`, editable in /cms)
// ==========================================
const CONTACT_SETTING_KEY = 'contact_info';
const CONTACT_FIELDS = [
  { key: 'email', label: 'Email liên hệ', placeholder: 'anie.research@vnu.edu.vn', default: 'anie.research@vnu.edu.vn' },
  { key: 'website_url', label: 'Website', placeholder: 'https://...', default: 'https://hmiuet.wordpress.com/' },
  { key: 'facebook_url', label: 'Facebook', placeholder: 'https://www.facebook.com/...', default: 'https://www.facebook.com/hmiuet' },
  { key: 'lab_name', label: 'Tên phòng thí nghiệm', placeholder: 'Human Machine Interaction Laboratory (HMI Lab)', default: 'Human Machine Interaction Laboratory (HMI Lab)' },
  { key: 'lab_short', label: 'Tên viết tắt', placeholder: 'HMI Lab', default: 'HMI Lab' },
  { key: 'faculty', label: 'Khoa / Trường', placeholder: 'Faculty of Information Technology • VNU-UET', default: 'Faculty of Information Technology • VNU-UET' },
  { key: 'address', label: 'Địa chỉ hiển thị', placeholder: 'Nhà E3, 144 Xuân Thủy, Cầu Giấy, Hà Nội', default: 'Nhà E3, 144 Xuân Thủy, Cầu Giấy, Hà Nội (VNU-UET)' },
  { key: 'address_en', label: 'Địa chỉ hiển thị (tiếng Anh)', placeholder: 'E3 Building, 144 Xuan Thuy, Cau Giay, Hanoi, Vietnam', default: 'E3 Building, 144 Xuan Thuy, Cau Giay, Hanoi, Vietnam (VNU-UET)' },
  { key: 'map_query', label: 'Địa điểm trên Google Maps (tên hoặc địa chỉ để tìm)', placeholder: 'Trường Đại học Công nghệ - ĐHQGHN, 144 Xuân Thủy...', default: 'Trường Đại học Công nghệ - ĐHQGHN, 144 Xuân Thủy, Cầu Giấy, Hà Nội' }
];
let siteSettings = {};

function getContactInfo() {
  let saved = {};
  try { saved = JSON.parse(siteSettings[CONTACT_SETTING_KEY] || '{}') || {}; } catch (e) { saved = {}; }
  const info = {};
  CONTACT_FIELDS.forEach(f => { info[f.key] = typeof saved[f.key] === 'string' ? saved[f.key].trim() : f.default; });
  // Settings saved before address_en existed: don't pair a customised address with the default English one.
  const viDefault = CONTACT_FIELDS.find(f => f.key === 'address').default;
  if (typeof saved.address_en !== 'string' && info.address !== viDefault) info.address_en = '';
  return info;
}

function safeHttpUrl(url) {
  return /^https?:\/\//i.test(url || '') ? url : '';
}

// Fills every element bound with data-c-* attributes; elements marked data-c-optional are hidden when empty.
function applyContactInfo() {
  const info = getContactInfo();
  const mapQ = encodeURIComponent(info.map_query || info.address || '');
  const mapLang = encodeURIComponent(window.ANIE_SITE_LANG || 'en'); // Google Maps UI and labels follow the chosen language
  const shortUrl = u => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/^facebook\.com/i, 'fb.com').replace(/\/$/, '');
  const binders = {
    'data-c-text': (el, k) => {
      // The address has its own English version; Vietnamese visitors (and the CMS) see the Vietnamese one.
      const value = k === 'address' && getLang() !== 'vi' ? (info.address_en || info.address) : info[k];
      el.textContent = value || '';
      return value;
    },
    'data-c-href': (el, k) => { const u = safeHttpUrl(info[k]); el.href = u || '#'; return u; },
    'data-c-url-text': (el, k) => { const u = safeHttpUrl(info[k]); el.textContent = u ? shortUrl(u) : ''; return u; },
    // Open Gmail's compose window in a new tab: mailto: does nothing on machines without a default mail app
    'data-c-compose': (el, k) => {
      el.href = info[k] ? 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(info[k]) : '#';
      el.target = '_blank';
      el.rel = 'noopener noreferrer';
      return info[k];
    },
    'data-c-email-text': (el, k) => { el.textContent = (info[k] || '').replace('@', '(@)'); return info[k]; },
    'data-c-map-link': el => { el.href = mapQ ? `https://maps.google.com/?q=${mapQ}&hl=${mapLang}` : '#'; return mapQ; },
    'data-c-map-embed': el => {
      const src = mapQ ? `https://maps.google.com/maps?q=${mapQ}&t=&z=16&ie=UTF8&iwloc=&output=embed&hl=${mapLang}` : '';
      if (src && el.getAttribute('src') !== src) el.setAttribute('src', src);
      return src;
    }
  };
  Object.entries(binders).forEach(([attr, bind]) => {
    document.querySelectorAll(`[${attr}]`).forEach(el => {
      const hasValue = bind(el, el.getAttribute(attr));
      if (el.hasAttribute('data-c-optional')) el.classList.toggle('hidden', !hasValue);
    });
  });
  // Separator between website and Facebook only when both are shown
  document.querySelectorAll('[data-c-sep]').forEach(el =>
    el.classList.toggle('hidden', !(safeHttpUrl(info.website_url) && safeHttpUrl(info.facebook_url))));
}

// ── CMS editor (cms.html) ──
let contactFormRendered = false;
function renderContactInfoForm(force = false) {
  const form = document.getElementById('contactInfoFields');
  if (!form || (contactFormRendered && !force)) return;
  const info = getContactInfo();
  form.innerHTML = CONTACT_FIELDS.map(f => `
    <label class="flex flex-col gap-1">
      <span class="font-semibold text-slate-700">${f.label}</span>
      <input name="${f.key}" type="${f.key === 'email' ? 'email' : (f.key.endsWith('_url') ? 'url' : 'text')}" value="${escapeHtml(info[f.key] || '')}"
             placeholder="${f.placeholder}" class="w-full px-2.5 py-1.5 rounded border border-slate-300 text-[12px]" />
    </label>
  `).join('');
  contactFormRendered = true;
}

function showContactFeedback(msg, ok = true) {
  const el = document.getElementById('contactInfoFeedback');
  if (!el) return;
  el.textContent = msg;
  el.className = `px-3 py-1.5 rounded-lg border font-bold text-xs ${ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`;
  setTimeout(() => el.classList.add('hidden'), 3500);
}

async function saveContactInfo(event, resetToDefault = false) {
  if (event) event.preventDefault();
  const form = document.getElementById('contactInfoForm');
  const info = {};
  CONTACT_FIELDS.forEach(f => { info[f.key] = resetToDefault ? f.default : String(form.elements[f.key].value || '').trim(); });
  for (const k of ['website_url', 'facebook_url']) {
    if (info[k] && !safeHttpUrl(info[k])) return showContactFeedback('Link phải bắt đầu bằng http:// hoặc https://', false);
  }
  try {
    const res = await fetch(`${API_BASE}/api/settings/${CONTACT_SETTING_KEY}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: JSON.stringify(info) })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    siteSettings[CONTACT_SETTING_KEY] = JSON.stringify(info);
    renderContactInfoForm(true);
    showContactFeedback(resetToDefault ? 'Đã khôi phục thông tin liên hệ mặc định.' : 'Đã lưu thông tin liên hệ.');
  } catch (err) {
    showContactFeedback('Không lưu được thông tin liên hệ (cần đăng nhập và kết nối server).', false);
  }
}

// ==========================================
// RENDER FUNCTIONS FOR ALL MAIN TABS (INDEX-BASED, NO ID)
// ==========================================
function renderAllSections() {
  if (!document.getElementById('publicShowcaseView')) { // CMS page: no public sections
    renderContactInfoForm();
    renderCMSTableCountCards();
    lucide.createIcons();
    return;
  }
  applyContactInfo();
  renderPublications();
  renderProjects();
  renderPeople();
  renderCollaboration();
  renderCMSTableCountCards();
  lucide.createIcons();
}

// Year used for sorting: the latest 4-digit year in the field ("2024-2025" → 2025); null if there is none.
function publicationYear(pub) {
  const years = String(pub.year ?? '').match(/\b(19|20)\d{2}\b/g);
  return years ? Math.max(...years.map(Number)) : null;
}

// 1. PUBLICATIONS -> Completed Reviews & Studies
// Selected domain chip (lower-cased keyword) or 'ALL'.
var pubDomainFilter = 'ALL';
function setPubDomainFilter(key) {
  // Clicking the active chip again returns to "All".
  pubDomainFilter = (key === pubDomainFilter) ? 'ALL' : (key || 'ALL');
  renderPublications();
}

function renderPublications() {
  const container = document.getElementById('publicationsContainer');
  if (!container) return;

  const pubCol = getPubTypeColumn();
  const typeKey = pubCol ? pubCol.name : 'pub_type';

  // Domain keyword chips (case-insensitive de-dup, first spelling wins), with counts.
  const domainCounts = new Map();
  (db.publications || []).forEach(pub => {
    const seen = new Set();
    splitMultiValue(pub.domain).forEach(label => {
      const key = label.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      const entry = domainCounts.get(key) || { label, count: 0 };
      entry.count++;
      domainCounts.set(key, entry);
    });
  });
  if (pubDomainFilter !== 'ALL' && !domainCounts.has(pubDomainFilter)) pubDomainFilter = 'ALL';
  const chipBox = document.getElementById('pubDomainFilter');
  if (chipBox) {
    const chip = (key, label, count) => {
      const active = pubDomainFilter === key;
      const cls = active
        ? 'bg-teal-700 text-white border-teal-700 shadow-sm'
        : 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100 hover:border-teal-300';
      return `<button type="button" data-domain="${escapeAttr(key)}" onclick="setPubDomainFilter(this.dataset.domain)" aria-pressed="${active}"
        class="px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors ${cls}"><span class="${key === 'ALL' ? '' : 'notranslate'}" ${key === 'ALL' ? '' : 'translate="no"'}>${escapeHtml(label)}</span><span class="ml-1.5 ${active ? 'text-teal-100' : 'text-teal-600/70'} font-semibold">${count}</span></button>`;
    };
    // Most publications first; ties alphabetically.
    const sorted = [...domainCounts.entries()].sort((a, b) => b[1].count - a[1].count || a[1].label.localeCompare(b[1].label));
    chipBox.innerHTML = chip('ALL', tr('All', 'Tất cả'), (db.publications || []).length) +
      sorted.map(([key, e]) => chip(key, e.label, e.count)).join('');
    chipBox.classList.toggle('hidden', sorted.length === 0);
  }

  const indexed = (db.publications || []).map((pub, rowIndex) => ({ pub, rowIndex }));
  const sortEl = document.getElementById('pubSort');
  const sortMode = sortEl ? sortEl.value : 'custom';
  const sortDir = sortMode === 'oldest' ? 1 : -1;
  const list = indexed
    .filter(({ pub }) => pubDomainFilter === 'ALL' ||
      splitMultiValue(pub.domain).some(d => d.toLowerCase() === pubDomainFilter))
    .sort((a, b) => {
      if (sortMode === 'custom') return a.rowIndex - b.rowIndex; // order set in the CMS
      const ya = publicationYear(a.pub), yb = publicationYear(b.pub);
      if (ya === null && yb === null) return a.rowIndex - b.rowIndex;
      if (ya === null) return 1;           // no year → always at the end
      if (yb === null) return -1;
      return (ya - yb) * sortDir || a.rowIndex - b.rowIndex;
    });
  const coreFields = ['title', typeKey, 'venue', 'domain', 'year', 'authors', 'status'];

  container.innerHTML = list.map(({ pub, rowIndex }) => {
    const extraImgCount = Array.isArray(pub.extra_images) ? pub.extra_images.length : 0;
    const extraVidCount = Array.isArray(pub.extra_videos) ? pub.extra_videos.length : 0;
    const extraLinkCount = Array.isArray(pub.extra_links) ? pub.extra_links.length : 0;
    const mediaCount = extraImgCount + extraVidCount + extraLinkCount;
    return `
    <div onclick="openRecordPage('publications', ${rowIndex})"
      class="emog-card cursor-pointer group rounded-2xl border border-slate-200/90 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-indigo-500">
      <div class="space-y-1.5 flex-1">
        <!-- Bibliographic data is shown exactly as entered: never machine-translated -->
        <div class="notranslate flex flex-wrap items-center gap-2" translate="no">
          ${splitMultiValue(pub[typeKey]).map(t => `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-900 border border-indigo-200">${escapeHtml(t)}</span>`).join('')}
          ${renderTagChips(pub.domain)}
          <span class="text-xs text-slate-400">• ${escapeHtml(pub.year || '')}</span>
        </div>
        <h4 class="notranslate font-extrabold text-slate-900 group-hover:text-[#1e3d54] text-sm sm:text-base transition" translate="no">${escapeHtml(pub.title || '')}</h4>
        ${pub.venue ? `<div class="notranslate text-xs font-semibold italic text-slate-700" translate="no">${escapeHtml(pub.venue)}</div>` : ''}
        <div class="notranslate text-xs text-slate-500" translate="no">${escapeHtml(pub.authors || 'ANIE Research Group')}</div>
        ${renderCustomFieldsHTML('publications', pub, coreFields)}
        ${renderInlineExtraVideosOnCard(pub)}
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <span class="px-3 py-1 rounded-full bg-indigo-50 text-indigo-900 group-hover:bg-[#1e3d54] group-hover:text-white text-xs font-bold transition">
          ${tr('Details', 'Chi tiết')} ${mediaCount > 0 ? `(+${mediaCount})` : ''} ➔
        </span>
      </div>
    </div>
  `}).join('') || `<div class="text-center py-10 text-xs text-slate-500">${tr('No publications in this category yet.', 'Chưa có công bố nào trong mục này.')}</div>`;
}

// 2. PROJECTS -> One clean, searchable grid of sub-projects (table: demos_products)
const PROJECT_STATUS_STYLES = {
  'Đang lên kế hoạch': 'bg-slate-100 text-slate-700',
  'Đang triển khai': 'bg-teal-50 text-teal-800',
  'Thử nghiệm / Pilot': 'bg-indigo-50 text-indigo-800',
  'Hoàn thành': 'bg-emerald-50 text-emerald-800',
  'Tạm dừng': 'bg-amber-50 text-amber-900'
};

function getProjectProgress(prod) {
  if (prod.progress === undefined || prod.progress === null || String(prod.progress).trim() === '') return null;
  const n = Number(String(prod.progress).replace('%', ''));
  return isNaN(n) ? null : Math.max(0, Math.min(100, Math.round(n)));
}

function renderProjects() {
  const container = document.getElementById('projectsContainer');
  if (!container) return;

  const searchEl = document.getElementById('projectSearch');
  const query = (searchEl ? searchEl.value : '').trim().toLowerCase();
  const list = (db.demos_products || [])
    .map((prod, rowIndex) => ({ prod, rowIndex }))
    .filter(({ prod }) => !query || [prod.name, prod.target_condition, prod.project_status, prod.tech_stack, prod.description]
      .some(v => v && String(v).toLowerCase().includes(query)));

  container.innerHTML = list.map(({ prod, rowIndex }) => {
    const name = String(prod.name || tr('ANIE project', 'Dự án ANIE'));
    const fallback = `https://placehold.co/640x360/1e3d54/ffffff?text=${encodeURIComponent(name.split(' ').slice(0, 3).join(' '))}`;
    const thumb = prod.thumbnail_url && prod.thumbnail_url.trim() !== '' ? prod.thumbnail_url : fallback;
    const pct = getProjectProgress(prod);
    const statusStyle = PROJECT_STATUS_STYLES[prod.project_status] || 'bg-slate-100 text-slate-700';
    return `
    <button type="button" onclick="openRecordPage('demos_products', ${rowIndex})"
      class="group text-left rounded-2xl bg-white border border-slate-200/80 overflow-hidden flex flex-col hover:border-[#1e3d54]/40 hover:shadow-lg hover:-translate-y-1 transition duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600">
      <div class="relative w-full aspect-video bg-slate-100 overflow-hidden">
        <img src="${escapeHtml(thumb)}" alt="${escapeHtml(name)}" loading="lazy"
             class="w-full h-full object-cover group-hover:scale-[1.03] transition duration-500"
             ${imgFallbackAttrs(fallback)} />
        ${prod.project_status ? `<span class="absolute top-3 left-3 px-2.5 py-0.5 rounded-full text-[11px] font-bold shadow-sm ${statusStyle}">${escapeHtml(projectStatusLabel(prod.project_status))}</span>` : ''}
      </div>
      <div class="p-5 sm:p-6 flex flex-col flex-1">
        <h3 class="font-extrabold text-slate-900 text-sm sm:text-[15px] leading-snug group-hover:text-[#1e3d54] transition">${escapeHtml(name)}</h3>
        ${prod.target_condition ? `<p class="mt-1 text-xs font-semibold text-teal-700">${escapeHtml(prod.target_condition)}</p>` : ''}
        ${prod.description ? `<p class="mt-3 text-xs text-slate-600 leading-relaxed line-clamp-2">${escapeHtml(prod.description)}</p>` : ''}
        <div class="mt-auto pt-4 space-y-3">
          ${pct === null ? '' : `
          <div class="space-y-1.5">
            <div class="flex items-center justify-between text-[11px] font-semibold">
              <span class="text-slate-400">${tr('Progress', 'Tiến độ')}</span>
              <span class="text-[#1e3d54]">${pct}%</span>
            </div>
            <div class="h-1.5 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-label="${tr('Progress', 'Tiến độ')}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}">
              <div class="h-full rounded-full ${pct >= 100 ? 'bg-emerald-600' : 'bg-teal-600'}" style="width:${pct}%"></div>
            </div>
          </div>`}
          <span class="block text-[11px] font-bold text-slate-400 group-hover:text-[#1e3d54] transition">${tr('View project details →', 'Xem chi tiết dự án →')}</span>
        </div>
      </div>
    </button>
  `}).join('') || `<div class="col-span-full text-center py-12 text-sm text-slate-500">${tr('No matching projects found.', 'Không tìm thấy dự án phù hợp.')}</div>`;
}

// 3. TEAM -> One clean grid, in the order set in the CMS (drag and drop in the Team table)

function renderPeople() {
  const container = document.getElementById('peopleContainer');
  if (!container) return;

  const searchEl = document.getElementById('peopleSearch');
  const query = (searchEl ? searchEl.value : '').trim().toLowerCase();

  const list = (db.people || [])
    .map((person, rowIndex) => ({ person, rowIndex }))
    .filter(({ person }) => !query || [person.name, person.title, person.academic_rank, person.research_focus]
      .some(v => v && String(v).toLowerCase().includes(query)));

  // One continuous grid (in CMS order): photo on the left, name + research focus on the right.
  container.innerHTML = list.length ? `
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-8">
        ${list.map(({ person, rowIndex }) => {
          const displayName = person.name || tr('ANIE member', 'Thành viên ANIE');
          const { src, fallback } = personPhoto(person);
          const focus = splitMultiValue(person.research_focus).slice(0, 3);
          return `
          <a href="${personPath(rowIndex)}" onclick="openRecordPage('people', ${rowIndex}); return false;"
            class="group flex items-center gap-4 rounded-xl p-2 -m-2 hover:bg-slate-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600">
            <img src="${escapeHtml(src)}" alt="${escapeHtml(displayName)}" loading="lazy"
                 class="w-24 aspect-[5/6] rounded-md object-cover object-top bg-slate-100 shrink-0" ${imgFallbackAttrs(fallback)} />
            <div class="min-w-0">
              <h4 class="font-extrabold text-slate-900 text-[15px] leading-snug group-hover:text-teal-700 transition">${escapeHtml(displayName)}</h4>
              ${person.title ? `<p class="mt-0.5 text-xs text-slate-500 line-clamp-1">${escapeHtml(person.title)}</p>` : ''}
              ${focus.length ? `<ul class="mt-2 space-y-1">${focus.map(f => `
                <li class="flex items-start gap-1.5 text-xs text-slate-700"><span class="mt-[5px] w-1.5 h-1.5 rounded-full bg-teal-600 shrink-0"></span><span>${escapeHtml(f)}</span></li>`).join('')}
              </ul>` : ''}
            </div>
          </a>`;
        }).join('')}
      </div>
  ` : `<div class="text-center py-12 text-sm text-slate-500">${tr('No matching members found.', 'Không tìm thấy thành viên phù hợp.')}</div>`;
}

const PEOPLE_ROLE_VI = {
  'Core Leaders': 'Trưởng nhóm', 'Core Researchers': 'Nghiên cứu viên chính', 'Master Students': 'Học viên cao học',
  'Master Students - Year 2': 'Học viên cao học – Năm 2', 'Master Students - Year 1': 'Học viên cao học – Năm 1',
  'Undergraduate Students': 'Sinh viên', 'Alliance Cooperatives': 'Đối tác liên kết'
};
function peopleRoleLabel(role) { return getLang() === 'vi' && PEOPLE_ROLE_VI[role] ? PEOPLE_ROLE_VI[role] : role; }

function personPhoto(person) {
  const name = String(person.name || 'ANIE');
  const initials = name.split(' ').filter(Boolean).slice(-2).map(w => w[0]).join('').toUpperCase();
  const fallback = `https://placehold.co/300x360/1e3d54/ffffff?text=${encodeURIComponent(initials || 'ANIE')}`;
  return { src: person.avatar_url && String(person.avatar_url).trim() ? person.avatar_url : fallback, fallback };
}

// ── Detail pages (plain full pages, no modal): /team/<slug>, /publications/<slug>, /projects/<slug> ──
// The slug comes from the name/title (accents removed); a number is added for duplicates.
const DETAIL_PAGES = {
  people: { base: '/team', titleField: 'name', section: 'teams', back: ['The ANIE Team', 'Đội ngũ ANIE'] },
  publications: { base: '/publications', titleField: 'title', section: 'publications', back: ['Publications', 'Công bố khoa học'] },
  demos_products: { base: '/projects', titleField: 'name', section: 'projects', back: ['Projects', 'Dự án'] }
};
const DETAIL_PATH_RE = /^\/(teams?|publications|projects)\/([^/]+)\/?$/i;

function slugify(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
}
function recordSlugs(table) {
  const used = {};
  return (db[table] || []).map(r => {
    const base = slugify(r[DETAIL_PAGES[table].titleField]);
    used[base] = (used[base] || 0) + 1;
    return used[base] === 1 ? base : `${base}-${used[base]}`;
  });
}
function recordPath(table, rowIndex) { return DETAIL_PAGES[table].base + '/' + recordSlugs(table)[rowIndex]; }
function personPath(rowIndex) { return recordPath('people', rowIndex); }
function recordFromPath(pathname) {
  const m = String(pathname || '').match(DETAIL_PATH_RE);
  if (!m) return null;
  const table = { team: 'people', teams: 'people', publications: 'publications', projects: 'demos_products' }[m[1].toLowerCase()];
  const wanted = decodeURIComponent(m[2]).toLowerCase();
  const slugs = recordSlugs(table);
  let rowIndex = slugs.indexOf(wanted);
  // Links shared earlier were cut at 80 characters — still open them.
  if (rowIndex < 0 && wanted.length >= 70) rowIndex = slugs.findIndex(x => x.slice(0, 80).replace(/-+$/, '') === wanted);
  return { table, rowIndex };
}

// Small building blocks shared by the detail pages
const pageHasText = v => v !== undefined && v !== null && String(v).trim() !== '';
// pageSection(title, bodyHtml): `title` is plain text (escaped here), `bodyHtml` is already-safe HTML.
const pageSection = (title, body) => body ? `<div><h3 class="text-sm font-extrabold text-slate-900 mb-2">${escapeHtml(title)}</h3>${body}</div>` : '';
const pagePara = v => `<p class="text-sm text-slate-700 leading-relaxed whitespace-pre-line">${escapeHtml(v)}</p>`;
const pageBullets = items => items.length ? `<ul class="space-y-1">${items.map(f => `
  <li class="flex items-start gap-2 text-sm text-slate-700"><span class="mt-[7px] w-1.5 h-1.5 rounded-full bg-teal-600 shrink-0"></span><span>${escapeHtml(f)}</span></li>`).join('')}</ul>` : '';

function pageFieldValue(col, val) {
  if (col.type === 'image') return `<img src="${escapeHtml(val)}" alt="" class="max-w-xs rounded-lg border border-slate-200" />`;
  if (col.type === 'video') return renderVideoPlayerHTML(val);
  if (col.type === 'tags' || col.type === 'multiselect') return `<div class="flex flex-wrap gap-1.5">${renderTagChips(val)}</div>`;
  if (col.type === 'url') return `<a href="${escapeHtml(safeHref(val))}" target="_blank" rel="noopener" class="text-sm text-teal-700 font-semibold underline break-all">${escapeHtml(val)}</a>`;
  return pagePara(val);
}

// Every column not already shown in a fixed spot (keeps custom CMS columns visible)
function pageRemainingFields(table, record, skip) {
  return (TABLE_SCHEMAS[table] || [])
    .filter(col => col.name.toLowerCase() !== 'id' && !skip.includes(col.name) && pageHasText(record[col.name]))
    .map(col => ({ col, label: fieldLabel(table, col), html: pageFieldValue(col, col.name === 'project_status' ? projectStatusLabel(record[col.name]) : record[col.name]) }));
}

function pageMediaSections(record) {
  const links = Array.isArray(record.extra_links) ? record.extra_links : [];
  const images = Array.isArray(record.extra_images) ? record.extra_images : [];
  const videos = Array.isArray(record.extra_videos) ? record.extra_videos : [];
  return [
    pageSection(tr('Related links', 'Các đường dẫn liên quan'), links.length ? `<ul class="space-y-1">${links.map(l => `
      <li class="flex items-start gap-2 text-sm"><i data-lucide="link" class="w-3.5 h-3.5 mt-1 text-slate-400 shrink-0"></i><a href="${escapeHtml(safeHref(l.url))}" target="_blank" rel="noopener" class="text-teal-700 font-semibold hover:underline break-all">${escapeHtml(l.label || l.url)}</a></li>`).join('')}</ul>` : ''),
    pageSection(tr('Images', 'Hình ảnh'), images.length ? `<div class="grid grid-cols-2 sm:grid-cols-3 gap-3">${images.map((img, i) => `
      <figure class="space-y-1.5">
        <button type="button" onclick="openImageLightbox(${i})" title="${tr('View full image', 'Xem ảnh đầy đủ')}"
          class="w-full aspect-[4/3] flex items-center justify-center p-1.5 rounded-lg bg-slate-50 border border-slate-200 hover:border-teal-400 transition">
          <img src="${escapeHtml(img.url)}" alt="${escapeHtml(img.caption || '')}" loading="lazy" class="max-w-full max-h-full rounded" />
        </button>
        ${img.caption ? `<figcaption class="text-xs text-slate-600 leading-relaxed line-clamp-3" title="${escapeHtml(img.caption)}">${escapeHtml(img.caption)}</figcaption>` : ''}
      </figure>`).join('')}</div>` : ''),
    pageSection(tr('Videos', 'Video'), videos.length ? `<div class="space-y-5">${videos.map(v => `
      <div>${renderVideoPlayerHTML(v.url)}${v.caption ? `<p class="mt-1.5 text-xs text-slate-600">${escapeHtml(v.caption)}</p>` : ''}</div>`).join('')}</div>` : '')
  ].join('');
}

// ---- Team member: photo + contact on the left, name, bio and titled sections on the right ----
function buildPersonPage(person) {
  const displayName = person.name || tr('ANIE member', 'Thành viên ANIE');
  const { src, fallback } = personPhoto(person);
  const about = pageHasText(person.extended_notes) && String(person.extended_notes).trim() !== String(person.bio || '').trim() ? person.extended_notes : '';
  const extra = pageRemainingFields('people', person, ['avatar_url', 'name', 'role_category', 'title', 'academic_rank', 'research_focus', 'email', 'bio']);
  return { title: displayName, html: `
    <div class="grid grid-cols-1 md:grid-cols-[240px,1fr] gap-8 md:gap-12">
      <aside class="space-y-4">
        <img src="${escapeHtml(src)}" alt="${escapeHtml(displayName)}" class="w-full max-w-[240px] aspect-[5/6] object-cover object-top rounded-md bg-slate-100" ${imgFallbackAttrs(fallback)} />
        ${person.role_category ? `<span class="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-teal-50 text-teal-800 border border-teal-200">${escapeHtml(peopleRoleLabel(person.role_category))}</span>` : ''}
        ${pageHasText(person.title) ? `<p class="text-sm text-slate-600 leading-relaxed">${escapeHtml(person.title)}</p>` : ''}
        ${pageHasText(person.email) ? `<a href="mailto:${escapeHtml(person.email)}" class="flex items-center gap-2 text-sm font-semibold text-[#1e3d54] hover:text-teal-700"><i data-lucide="mail" class="w-4 h-4 shrink-0"></i><span class="min-w-0 [overflow-wrap:anywhere]">${escapeHtml(person.email)}</span></a>` : ''}
      </aside>
      <div class="space-y-7 min-w-0">
        <div>
          <h1 class="text-3xl sm:text-4xl font-extrabold text-[#1e3d54] leading-tight">${escapeHtml(displayName)}</h1>
          ${pageHasText(person.academic_rank) ? `<p class="mt-2 text-sm font-semibold text-slate-500">${escapeHtml(person.academic_rank)}</p>` : ''}
        </div>
        ${pageHasText(person.bio) ? `<p class="text-[15px] text-slate-800 leading-relaxed whitespace-pre-line">${escapeHtml(person.bio)}</p>` : ''}
        ${pageSection(tr('Research focus', 'Hướng nghiên cứu'), pageBullets(splitMultiValue(person.research_focus)))}
        ${pageSection(tr('About', 'Giới thiệu'), about ? pagePara(about) : '')}
        ${extra.map(f => pageSection(f.label, f.html)).join('')}
        ${pageMediaSections(person)}
      </div>
    </div>` };
}

// ---- Publication: type · year, title, authors, venue, fields, then abstract and materials ----
function buildPublicationPage(pub) {
  const typeCol = getPubTypeColumn();
  const typeKey = typeCol ? typeCol.name : 'pub_type';
  const title = pub.title || tr('Publication', 'Công bố');
  const abstract = pub.extended_notes || pub.content || pub.description || '';
  const extra = pageRemainingFields('publications', pub, ['title', typeKey, 'venue', 'domain', 'year', 'authors', 'status']);
  return { title, html: `
    <article class="max-w-3xl space-y-7">
      <header class="notranslate space-y-3" translate="no">
        <div class="flex flex-wrap items-center gap-2">
          ${splitMultiValue(pub[typeKey]).map(t => `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-900 border border-indigo-200">${escapeHtml(t)}</span>`).join('')}
          ${pageHasText(pub.year) ? `<span class="text-sm font-semibold text-slate-500">${escapeHtml(pub.year)}</span>` : ''}
        </div>
        <h1 class="text-2xl sm:text-3xl font-extrabold text-[#1e3d54] leading-tight">${escapeHtml(title)}</h1>
        ${pageHasText(pub.authors) ? `<p class="text-[15px] text-slate-800">${escapeHtml(pub.authors)}</p>` : ''}
        ${pageHasText(pub.venue) ? `<p class="text-sm italic font-semibold text-slate-600">${escapeHtml(pub.venue)}</p>` : ''}
        ${pageHasText(pub.domain) ? `<div class="flex flex-wrap gap-1.5 pt-1">${renderTagChips(pub.domain)}</div>` : ''}
      </header>
      <div class="border-t border-slate-200"></div>
      ${pageSection(tr('Abstract', 'Tóm tắt (Abstract)'), pageHasText(abstract) ? `<p class="text-[15px] text-slate-800 leading-relaxed whitespace-pre-line">${escapeHtml(abstract)}</p>` : '')}
      ${extra.map(f => pageSection(f.label, f.html)).join('')}
      ${pageMediaSections(pub)}
    </article>` };
}

// ---- Project: status, name, cover, progress, key facts list, description, results, materials ----
function buildProjectPage(prod) {
  const name = prod.name || tr('ANIE project', 'Dự án ANIE');
  const pct = getProjectProgress(prod);
  const statusStyle = PROJECT_STATUS_STYLES[prod.project_status] || 'bg-slate-100 text-slate-700';
  const description = prod.extended_notes || prod.description || '';
  const facts = pageRemainingFields('demos_products', prod,
    ['thumbnail_url', 'video_url', 'name', 'project_status', 'progress', 'target_condition', 'description', 'results']);
  return { title: name, html: `
    <article class="max-w-4xl space-y-8">
      <header class="space-y-3">
        <div class="flex flex-wrap items-center gap-2">
          ${prod.project_status ? `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${statusStyle}">${escapeHtml(projectStatusLabel(prod.project_status))}</span>` : ''}
          ${pageHasText(prod.target_condition) ? `<span class="text-sm font-semibold text-teal-700">${escapeHtml(prod.target_condition)}</span>` : ''}
        </div>
        <h1 class="text-2xl sm:text-3xl font-extrabold text-[#1e3d54] leading-tight">${escapeHtml(name)}</h1>
        ${pct === null ? '' : `
        <div class="max-w-md space-y-1.5">
          <div class="flex items-center justify-between text-xs font-semibold"><span class="text-slate-500">${tr('Progress', 'Tiến độ')}</span><span class="text-[#1e3d54]">${pct}%</span></div>
          <div class="h-1.5 rounded-full bg-slate-100 overflow-hidden"><div class="h-full rounded-full ${pct >= 100 ? 'bg-emerald-600' : 'bg-teal-600'}" style="width:${pct}%"></div></div>
        </div>`}
      </header>
      ${pageHasText(prod.video_url) ? `<div>${renderVideoPlayerHTML(prod.video_url)}</div>`
        : pageHasText(prod.thumbnail_url) ? `<img src="${escapeHtml(prod.thumbnail_url)}" alt="${escapeHtml(name)}" class="block max-w-full max-h-[460px] w-auto h-auto rounded-xl" onerror="this.remove()" />` : ''}
      ${pageSection(tr('Project description', 'Mô tả dự án'), pageHasText(description) ? `<p class="text-[15px] text-slate-800 leading-relaxed whitespace-pre-line">${escapeHtml(description)}</p>` : '')}
      ${pageSection(tr('Results', 'Kết quả'), pageHasText(prod.results) ? pagePara(prod.results) : '')}
      ${facts.length ? `
      <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-4 border-t border-slate-200 pt-6">
        ${facts.map(f => `<div class="min-w-0"><dt class="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">${escapeHtml(f.label)}</dt><dd>${f.html}</dd></div>`).join('')}
      </dl>` : ''}
      ${pageHasText(prod.video_url) && pageHasText(prod.thumbnail_url) ? pageSection(tr('Cover image', 'Ảnh minh họa'), `<img src="${escapeHtml(prod.thumbnail_url)}" alt="" class="max-w-sm rounded-lg border border-slate-200" />`) : ''}
      ${pageMediaSections(prod)}
    </article>` };
}

// Opens a record as its own page (public site). The CMS keeps the editable modal.
function openRecordPage(table, rowIndex, { updateUrl = true } = {}) {
  const record = (db[table] || [])[rowIndex];
  const box = document.getElementById('detailPageContainer');
  const cfg = DETAIL_PAGES[table];
  if (!cfg || window.ANIE_PAGE === 'cms' || !box) return openItemDetailModal(table, rowIndex);
  if (!record) return switchSection(cfg ? cfg.section : 'home');
  currentDetailTable = table;          // used by the image lightbox
  currentDetailIndex = rowIndex;

  const page = table === 'people' ? buildPersonPage(record)
    : table === 'publications' ? buildPublicationPage(record) : buildProjectPage(record);
  box.innerHTML = page.html;
  const back = document.getElementById('detailBackLink');
  if (back) {
    back.href = cfg.base;
    back.onclick = e => { e.preventDefault(); switchSection(cfg.section); };
    back.querySelector('span').textContent = tr(cfg.back[0], cfg.back[1]);
  }

  switchSection('detail', { updateUrl: false });
  const path = recordPath(table, rowIndex);
  if (updateUrl && window.location.pathname !== path) window.history.pushState(null, '', path);
  document.title = `${page.title} | ANIE`;
  if (window.lucide) lucide.createIcons();
}
function openPersonPage(rowIndex, opts) { openRecordPage('people', rowIndex, opts); }

// 4. COLLABORATION (Shown inside Contact drawer)
function renderCollaboration() {
  const container = document.getElementById('networkingPartnersContainer');
  if (!container) return;
  const indexed = (db.news_collaboration || []).map((item, rowIndex) => ({ item, rowIndex }));
  const partners = indexed.filter(({ item }) => item.entry_type === 'Partner Institution');
  const coreFields = ['cover_url', 'title', 'entry_type', 'date_or_spec', 'summary', 'content'];

  container.innerHTML = partners.map(({ item, rowIndex }) => {
    const mediaCount = (Array.isArray(item.extra_images) ? item.extra_images.length : 0) +
                       (Array.isArray(item.extra_videos) ? item.extra_videos.length : 0) +
                       (Array.isArray(item.extra_links) ? item.extra_links.length : 0);
    return `
    <div onclick="openItemDetailModal('news_collaboration', ${rowIndex})"
      class="emog-card cursor-pointer group rounded-2xl border border-slate-200/90 bg-white p-5 flex items-start justify-between gap-3 hover:border-[#1e3d54]">
      <div class="space-y-1.5 flex-1">
        <div class="flex items-center justify-between gap-2">
          <span class="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-800 text-[11px] font-bold border border-indigo-200">${escapeHtml(item.date_or_spec || '')}</span>
          <span class="text-[11px] font-bold text-[#1e3d54] group-hover:underline">${tr('Details', 'Chi tiết')} ${mediaCount > 0 ? `(+${mediaCount})` : ''} ➔</span>
        </div>
        <h4 class="font-extrabold text-slate-900 group-hover:text-[#1e3d54] text-sm pt-0.5 transition">${escapeHtml(item.title || '')}</h4>
        <p class="text-xs font-semibold text-teal-700">${escapeHtml(item.summary || '')}</p>
        <p class="text-xs text-slate-600 line-clamp-2">${escapeHtml(item.content || '')}</p>
        ${renderCustomFieldsHTML('news_collaboration', item, coreFields)}
        ${renderInlineExtraVideosOnCard(item)}
      </div>
    </div>
  `}).join('');
}

// ==========================================
// NAVIGATION & ACCESSIBILITY
// ==========================================
// Each section has its own address (anie.blife.ai/publications, /projects, …) so it can be
// shared, bookmarked and reloaded. server.js already serves index.html for unknown paths.
const SECTION_PATHS = { home: '/', publications: '/publications', projects: '/projects', teams: '/team', contact: '/contact' };

function sectionFromLocation() {
  const alias = { home: 'home', publications: 'publications', projects: 'projects', demo: 'projects', team: 'teams', teams: 'teams', contact: 'contact' };
  const path = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  // Old "#projects" style links only count on the root address.
  const name = (!path || path === 'index.html') ? window.location.hash.slice(1).toLowerCase() : path;
  const detail = name.match(/^(teams?|publications|projects)\/[^/]+$/); // a detail page lives under its section
  if (detail) return alias[detail[1]];
  return alias[name] || 'home';
}

// Show whatever the current address points to (used on back/forward and after data loads).
function routeFromLocation() {
  const rec = recordFromPath(window.location.pathname);
  if (rec && rec.rowIndex >= 0) {
    window.history.replaceState(null, '', recordPath(rec.table, rec.rowIndex)); // show the full address
    return openRecordPage(rec.table, rec.rowIndex, { updateUrl: false });
  }
  const section = sectionFromLocation();
  if (rec) window.history.replaceState(null, '', SECTION_PATHS[section]); // unknown item → its list
  switchSection(section, { updateUrl: false });
}

window.addEventListener('popstate', () => {
  if (window.ANIE_PAGE !== 'cms') routeFromLocation();
});

const PAGE_TITLE = document.title;

function switchSection(sectionKey, { updateUrl = true } = {}) {
  if (sectionKey === 'demo') sectionKey = 'projects';
  if (updateUrl && window.ANIE_PAGE !== 'cms') {
    const path = SECTION_PATHS[sectionKey] || '/';
    if (window.location.pathname !== path) window.history.pushState(null, '', path);
  }
  if (sectionKey !== 'detail') document.title = PAGE_TITLE;
  document.querySelectorAll('.emog-nav-btn').forEach(btn => btn.classList.remove('active-nav'));
  const activeBtn = document.getElementById('nav-' + (sectionKey === 'detail' ? (DETAIL_PAGES[currentDetailTable] || {}).section : sectionKey));
  if (activeBtn) activeBtn.classList.add('active-nav');

  const map = {
    home: 'sec-home',
    publications: 'sec-publications',
    projects: 'sec-projects',
    demo: 'sec-projects', // old links / bookmarks
    teams: 'sec-teams',
    detail: 'sec-detail',
    contact: 'sec-contact'
  };

  document.querySelectorAll('.portal-section').forEach(sec => sec.classList.add('hidden'));
  const target = document.getElementById(map[sectionKey] || 'sec-home');
  if (target) target.classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (typeof closeNavMenu === 'function') closeNavMenu();
  if (typeof replayAOS === 'function') replayAOS(target);
}

function toggleDyslexiaMode() {
  document.body.classList.toggle('dyslexia-mode');
  const isOn = document.body.classList.contains('dyslexia-mode');
  document.getElementById('dyslexiaStatus').textContent = isOn ? 'ON' : 'OFF';
}

function updatePartnerToggleLabel() {
  const drawer = document.getElementById('contactPartnerDrawer');
  const btn = document.getElementById('btnTogglePartnerDrawer');
  if (!drawer || !btn) return;
  btn.textContent = drawer.classList.contains('hidden')
    ? tr('Or fill in the collaboration form ▾', 'Hoặc gửi biểu mẫu đăng ký hợp tác ▾')
    : tr('Hide the collaboration form ▴', 'Ẩn biểu mẫu đăng ký hợp tác ▴');
}

function toggleContactPartnerDrawer() {
  const drawer = document.getElementById('contactPartnerDrawer');
  if (!drawer) return;

  const willOpen = drawer.classList.contains('hidden');
  drawer.classList.toggle('hidden');

  updatePartnerToggleLabel();

  if (willOpen) {
    requestAnimationFrame(() => {
      drawer.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}

// ==========================================
// MEMBER AUTHENTICATION & PORTAL MODE SWITCH
// ==========================================
// The CMS lives on /cms (cms.html); cmsLogout / login UI are defined there.
function logoutMemberPortal() {
  isMemberAuthenticated = false;
  if (typeof cmsLogout === 'function') cmsLogout();
}

function switchPortalMode(mode) {
  currentPortalMode = mode;
  const memberView = document.getElementById('memberCMSWorkspace');
  if (memberView) memberView.classList.toggle('hidden', mode !== 'member');
  if (mode === 'member') {
    selectCMSTable(currentCMSTable);
    renderCMSTableCountCards();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
  lucide.createIcons();
}

// ==========================================
// ANIE CMS WORKBENCH & TABLE RENDERER
// ==========================================
function renderCMSTableCountCards() {
  const container = document.getElementById('cmsTableCountCards');
  if (!container) return;
  const meta = [
    { key: 'people', label: 'people', desc: 'Team (Nhân sự)' },
    { key: 'publications', label: 'publications', desc: 'Publications (Công bố)' },
    { key: 'demos_products', label: 'demos_products', desc: 'Projects (Dự án con)' },
    { key: 'news_collaboration', label: 'news_collaboration', desc: 'Đối tác (Partners)' }
  ];
  container.innerHTML = meta.map(m => `
    <button onclick="selectCMSTable('${m.key}')" class="text-left p-3.5 rounded-xl border ${currentCMSTable === m.key ? 'border-2 border-indigo-900 bg-indigo-50/60' : 'border-slate-200 bg-white'} hover:border-indigo-400 transition">
      <div class="text-xl font-extrabold text-indigo-950">${(db[m.key] || []).length} <span class="text-xs font-semibold text-slate-500">bản ghi</span></div>
      <div class="text-xs font-bold text-slate-800 font-mono mt-0.5 truncate">${m.label}</div>
      <div class="text-[11px] text-slate-500 truncate">${m.desc}</div>
    </button>
  `).join('');
}

function selectCMSTable(tableName) {
  currentCMSTable = tableName;
  document.querySelectorAll('.cms-tab').forEach(btn => {
    btn.className = 'cms-tab px-3.5 py-2 rounded-lg bg-white text-slate-700 border border-slate-300';
  });
  const activeTab = document.getElementById('cms-tab-' + tableName);
  if (activeTab) {
    activeTab.className = 'cms-tab px-3.5 py-2 rounded-lg bg-indigo-900 text-white';
  }
  renderCMSTable();
  renderCMSTableCountCards();
}

function renderCMSTable() {
  const thead = document.getElementById('cmsTableHead');
  const tbody = document.getElementById('cmsTableBody');
  if (!thead || !tbody) return;

  const schema = (TABLE_SCHEMAS[currentCMSTable] || []).filter(c => c.name.toLowerCase() !== 'id');
  const rows = db[currentCMSTable] || [];
  const q = (document.getElementById('cmsSearchInput')?.value || '').toLowerCase().trim();

  const statusEl = document.getElementById('cmsTableStatus');
  if (statusEl) {
    statusEl.textContent = `SELECT * FROM ${currentCMSTable} (${rows.length} rows);`;
  }

  thead.innerHTML = `
    <tr>
      <th class="p-3 border-r border-slate-200 w-16 text-center" title="Kéo thả (hoặc dùng mũi tên) để đổi thứ tự hiển thị ngoài trang công khai">Thứ tự</th>
      ${schema.map(c => `<th class="p-3 border-r border-slate-200">${escapeHtml(c.label)} <span class="text-[10px] font-mono text-indigo-700 block">(${escapeHtml(c.name)})</span></th>`).join('')}
      <th class="p-3 text-right">Thao tác</th>
    </tr>
  `;

  const indexedRows = rows.map((r, idx) => ({ r, idx }));
  const filtered = indexedRows.filter(({ r }) => !q || JSON.stringify(r).toLowerCase().includes(q));

  // Reordering only makes sense on the full list (a filtered list hides rows)
  const canReorder = !q;
  const handleHint = canReorder ? 'Kéo để đổi thứ tự' : 'Xóa ô lọc để sắp xếp thứ tự';
  const arrowCls = 'block mx-auto leading-none px-1 text-[10px] text-slate-400 hover:text-indigo-700 disabled:opacity-30 disabled:hover:text-slate-400';
  tbody.innerHTML = filtered.map(({ r, idx }) => `
    <tr class="hover:bg-slate-50" data-row-idx="${idx}">
      <td class="p-2 border-r border-slate-100 text-center select-none">
        <button type="button" ${canReorder ? '' : 'disabled'} title="${handleHint}" onclick="moveRecordBy('${currentCMSTable}', ${idx}, -1)" class="${arrowCls}" ${idx === 0 ? 'disabled' : ''}>▲</button>
        <span class="${canReorder ? 'cursor-grab text-slate-500 hover:text-indigo-700' : 'text-slate-300'} text-base leading-none" title="${handleHint}"
          ${canReorder ? 'onmousedown="this.closest(\'tr\').draggable = true" onmouseup="this.closest(\'tr\').draggable = false"' : ''}>⠿</span>
        <button type="button" ${canReorder ? '' : 'disabled'} title="${handleHint}" onclick="moveRecordBy('${currentCMSTable}', ${idx}, 1)" class="${arrowCls}" ${idx === rows.length - 1 ? 'disabled' : ''}>▼</button>
      </td>
      ${schema.map(c => {
        const val = r[c.name] !== undefined ? r[c.name] : '';
        if (c.type === 'image') {
          return `<td class="p-3 border-r border-slate-100">
            <div class="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white overflow-hidden">
              <img src="${escapeHtml(val || 'https://placehold.co/80x80/e2e8f0/475569?text=IMG')}" class="w-auto h-auto max-w-[64px] max-h-[52px] object-contain block" />
            </div>
          </td>`;
        }
        if (c.type === 'video') {
          return `<td class="p-3 border-r border-slate-100">
            ${val ? `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-800 border border-rose-200 font-semibold text-[11px]">🎬 Đã gắn video</span>` : `<span class="text-slate-400">—</span>`}
          </td>`;
        }
        return `<td class="p-3 border-r border-slate-100 max-w-xs truncate" title="${escapeHtml(val)}">${escapeHtml(val)}</td>`;
      }).join('')}
      <td class="p-3 text-right whitespace-nowrap space-x-1">
        <button onclick="openItemDetailModal('${currentCMSTable}', ${idx})" class="px-2.5 py-1 rounded bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-semibold">Ảnh / Video / Link</button>
        <button onclick="openRecordModal('${currentCMSTable}', ${idx})" class="px-2.5 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-semibold">Sửa</button>
        <button onclick="duplicateRecord('${currentCMSTable}', ${idx})" title="Tạo bản sao ngay bên dưới và mở để chỉnh sửa" class="px-2.5 py-1 rounded bg-teal-50 hover:bg-teal-100 text-teal-800 font-semibold">Nhân bản</button>
        <button onclick="deleteRecord('${currentCMSTable}', ${idx})" class="px-2.5 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold">Xóa</button>
      </td>
    </tr>
  `).join('');
}

// ── Reorder records (the array order is the display order on the public site) ──
function moveRecord(tableName, from, insertBefore) {
  const arr = db[tableName];
  if (!Array.isArray(arr) || from < 0 || from >= arr.length) return;
  const to = insertBefore > from ? insertBefore - 1 : insertBefore; // index after removing the dragged row
  if (to === from || to < 0 || to >= arr.length) return;
  const [item] = arr.splice(from, 1);
  arr.splice(to, 0, item);
  commitToServer();
}
function moveRecordBy(tableName, idx, delta) {
  moveRecord(tableName, idx, delta > 0 ? idx + 2 : idx - 1);
}

(function initRecordDragAndDrop() {
  const tbody = document.getElementById('cmsTableBody');
  if (!tbody) return;
  let dragIdx = null;
  const clearMarks = () => tbody.querySelectorAll('tr').forEach(tr => tr.classList.remove('drop-before', 'drop-after', 'opacity-40'));
  const dropInfo = e => {
    const tr = e.target.closest('tr[data-row-idx]');
    if (!tr) return null;
    const idx = Number(tr.dataset.rowIdx);
    const rect = tr.getBoundingClientRect();
    return { tr, idx, after: e.clientY > rect.top + rect.height / 2 };
  };
  tbody.addEventListener('dragstart', e => {
    const tr = e.target.closest && e.target.closest('tr[data-row-idx]');
    if (!tr) return;
    dragIdx = Number(tr.dataset.rowIdx);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(dragIdx));
    setTimeout(() => tr.classList.add('opacity-40'), 0);
  });
  tbody.addEventListener('dragover', e => {
    if (dragIdx === null) return;
    const info = dropInfo(e);
    if (!info) return;
    e.preventDefault();
    clearMarks();
    tbody.querySelector(`tr[data-row-idx="${dragIdx}"]`)?.classList.add('opacity-40');
    info.tr.classList.add(info.after ? 'drop-after' : 'drop-before');
  });
  tbody.addEventListener('drop', e => {
    if (dragIdx === null) return;
    const info = dropInfo(e);
    e.preventDefault();
    const from = dragIdx;
    dragIdx = null;
    clearMarks();
    if (info) moveRecord(currentCMSTable, from, info.after ? info.idx + 1 : info.idx);
  });
  tbody.addEventListener('dragend', () => {
    dragIdx = null;
    clearMarks();
    tbody.querySelectorAll('tr').forEach(tr => { tr.draggable = false; });
  });
})();

// ==========================================
// DYNAMIC SCHEMA MANAGER (ADD / EDIT / REMOVE ANY COLUMN & SELECT OPTIONS)
// ==========================================
function openSchemaModal(tableName) {
  currentCMSTable = tableName;
  stripIdFromAllTables();
  resetSchemaColumnForm();
  document.getElementById('schemaModalTitle').textContent = `Cấu trúc Bảng [${tableName}] – Thêm/Sửa/Xóa Trường & Tùy chọn`;
  document.getElementById('schemaTableBadge').textContent = `TABLE: ${tableName}`;
  renderSchemaFieldsList();
  document.getElementById('schemaModal').classList.remove('hidden');
  lucide.createIcons();
}

function closeSchemaModal() {
  resetSchemaColumnForm();
  document.getElementById('schemaModal').classList.add('hidden');
}

function autoGenerateFieldKey(labelVal) {
  if (editingSchemaColKey) return;
  const keyInput = document.getElementById('newColKey');
  if (!keyInput) return;
  keyInput.value = labelVal
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function toggleSelectOptionsInput(typeVal) {
  const wrapper = document.getElementById('newColOptionsWrapper');
  if (wrapper) wrapper.classList.toggle('hidden', !hasOptionList(typeVal));
}

function startEditSchemaField(colName) {
  const schema = TABLE_SCHEMAS[currentCMSTable] || [];
  const col = schema.find(c => c.name === colName);
  if (!col) return;

  editingSchemaColKey = col.name;
  document.getElementById('newColLabel').value = col.label || '';
  const keyInput = document.getElementById('newColKey');
  keyInput.value = col.name;
  keyInput.readOnly = true;
  keyInput.classList.add('bg-slate-100', 'text-slate-500');

  document.getElementById('newColType').value = col.type || 'text';
  document.getElementById('newColDefault').value = col.defaultValue || '';
  document.getElementById('newColRequired').checked = Boolean(col.required);

  toggleSelectOptionsInput(col.type);
  document.getElementById('newColOptions').value = Array.isArray(col.options) ? col.options.join(', ') : '';

  document.getElementById('schemaFormHeading').innerHTML = `
    <i data-lucide="sliders" class="w-4 h-4 text-amber-600"></i>
    <span class="text-amber-900">Đang chỉnh sửa trường [${escapeHtml(col.name)}]</span>
  `;
  document.getElementById('btnSubmitSchemaColText').textContent = `Lưu cập nhật [${col.name}]`;
  document.getElementById('btnSubmitSchemaCol').className = 'px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center gap-1.5 shadow-sm';
  document.getElementById('btnCancelEditCol').classList.remove('hidden');
  lucide.createIcons();
}

function resetSchemaColumnForm() {
  editingSchemaColKey = null;
  const form = document.getElementById('addColumnForm');
  if (form) form.reset();
  const fb = document.getElementById('schemaFormFeedback');
  if (fb) fb.classList.add('hidden');
  const keyInput = document.getElementById('newColKey');
  if (keyInput) {
    keyInput.readOnly = false;
    keyInput.classList.remove('bg-slate-100', 'text-slate-500');
  }
  toggleSelectOptionsInput('text');
  const heading = document.getElementById('schemaFormHeading');
  if (heading) {
    heading.innerHTML = `<i data-lucide="plus-circle" class="w-4 h-4 text-teal-600"></i><span>Bổ sung Trường thông tin mới</span>`;
  }
  const btnText = document.getElementById('btnSubmitSchemaColText');
  if (btnText) btnText.textContent = 'Thêm Trường vào Bảng';
  const btnSubmit = document.getElementById('btnSubmitSchemaCol');
  if (btnSubmit) btnSubmit.className = 'px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold flex items-center gap-1.5 shadow-sm';
  const cancelBtn = document.getElementById('btnCancelEditCol');
  if (cancelBtn) cancelBtn.classList.add('hidden');
  lucide.createIcons();
}

function renderSchemaFieldsList() {
  const schema = (TABLE_SCHEMAS[currentCMSTable] || []).filter(col => col.name.toLowerCase() !== 'id');
  const tbody = document.getElementById('schemaFieldsList');
  if (!tbody) return;
  tbody.innerHTML = schema.map(col => {
    const isSelect = hasOptionList(col.type) && Array.isArray(col.options);
    return `
    <tr class="hover:bg-slate-50 ${editingSchemaColKey === col.name ? 'bg-amber-50/70' : ''}">
      <td class="p-2.5 font-mono font-bold text-indigo-900 align-top">${escapeHtml(col.name)}</td>
      <td class="p-2.5 align-top">
        <div class="text-slate-800 font-semibold">${escapeHtml(col.label)}</div>
        ${isSelect ? `<div class="flex flex-wrap gap-1 mt-1.5">${col.options.map(opt => `<span class="px-2 py-0.5 rounded bg-indigo-50 text-indigo-900 border border-indigo-200 text-[10px] font-semibold">${escapeHtml(opt)}</span>`).join('')}</div>` : ''}
      </td>
      <td class="p-2.5 align-top whitespace-nowrap">
        <span class="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 font-mono text-[11px] font-bold uppercase">${escapeHtml(col.type)}</span>
      </td>
      <td class="p-2.5 text-right align-top whitespace-nowrap">
        <div class="inline-flex items-center justify-end gap-1.5">
          <button type="button" data-col="${escapeHtml(col.name)}" onclick="startEditSchemaField(this.dataset.col)" class="px-2.5 py-1 rounded bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-semibold">
            ${isSelect ? 'Sửa tùy chọn / Nhãn' : 'Sửa trường'}
          </button>
          <button type="button" data-col="${escapeHtml(col.name)}" onclick="removeSchemaField(this.dataset.col)" class="px-2.5 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold">
            Xóa trường
          </button>
        </div>
      </td>
    </tr>
  `}).join('');
}

function handleAddSchemaField(e) {
  e.preventDefault();
  const label = document.getElementById('newColLabel').value.trim();
  const name = document.getElementById('newColKey').value.trim();
  const type = document.getElementById('newColType').value;
  const defaultValue = document.getElementById('newColDefault').value;
  const required = document.getElementById('newColRequired').checked;
  const optionsRaw = document.getElementById('newColOptions').value;
  const fb = document.getElementById('schemaFormFeedback');
  if (!name || !label) return;

  if (name.toLowerCase() === 'id') {
    if (fb) {
      fb.textContent = 'Trường "id" đã bị vô hiệu hóa theo quy định cấu trúc bảng.';
      fb.classList.remove('hidden');
    }
    return;
  }
  if (!editingSchemaColKey && !/^[A-Za-z0-9_]+$/.test(name)) {
    if (fb) {
      fb.textContent = 'Mã trường chỉ được gồm chữ cái không dấu, chữ số và dấu gạch dưới (_).';
      fb.classList.remove('hidden');
    }
    return;
  }

  if (!Array.isArray(TABLE_SCHEMAS[currentCMSTable])) {
    TABLE_SCHEMAS[currentCMSTable] = JSON.parse(JSON.stringify(DEFAULT_TABLE_SCHEMAS[currentCMSTable] || []));
  }
  if (!Array.isArray(db[currentCMSTable])) {
    db[currentCMSTable] = [];
  }

  const schema = TABLE_SCHEMAS[currentCMSTable];
  const parsedOptions = hasOptionList(type) ? optionsRaw.split(',').map(s => s.trim()).filter(Boolean) : undefined;

  if (editingSchemaColKey) {
    const idx = schema.findIndex(c => c.name === editingSchemaColKey);
    if (idx !== -1) {
      schema[idx] = {
        ...schema[idx],
        label,
        type,
        required,
        defaultValue,
        options: hasOptionList(type) ? (parsedOptions && parsedOptions.length > 0 ? parsedOptions : ['Lựa chọn 1', 'Lựa chọn 2']) : undefined
      };
    }
    resetSchemaColumnForm();
    commitSchemas();
    renderSchemaFieldsList();
    return;
  }

  if (schema.some(c => c.name === name)) {
    if (fb) {
      fb.textContent = `Trường "${name}" đã tồn tại trong bảng này.`;
      fb.classList.remove('hidden');
    }
    return;
  }
  const newCol = { name, label, type, required, defaultValue, core: false };
  if (hasOptionList(type)) newCol.options = parsedOptions && parsedOptions.length > 0 ? parsedOptions : ['Lựa chọn 1', 'Lựa chọn 2'];
  schema.push(newCol);

  (db[currentCMSTable] || []).forEach(row => {
    if (row[name] === undefined) row[name] = type === 'number' ? Number(defaultValue || 0) : (defaultValue || '');
  });

  resetSchemaColumnForm();
  commitSchemas();
  renderSchemaFieldsList();
}

function removeSchemaField(colName) {
  if (editingSchemaColKey === colName) {
    resetSchemaColumnForm();
  }
  TABLE_SCHEMAS[currentCMSTable] = (TABLE_SCHEMAS[currentCMSTable] || []).filter(c => c.name !== colName);
  (db[currentCMSTable] || []).forEach(row => {
    if (row && typeof row === 'object') {
      delete row[colName];
    }
  });
  commitSchemas();
  renderSchemaFieldsList();
}

// ==========================================
// ITEM DETAIL POP-UP MODAL (INDEX-BASED, NO ID)
// ==========================================
let currentDetailTable = null;
let currentDetailIndex = null;

function openItemDetailModal(tableName, rowIndex) {
  const record = (db[tableName] || [])[rowIndex];
  if (!record) return;

  currentDetailTable = tableName;
  currentDetailIndex = rowIndex;

  const schema = (TABLE_SCHEMAS[tableName] || []).filter(col => col.name.toLowerCase() !== 'id');
  const titleVal = record.name || record.title || record.item_name || tr('Details', 'Chi tiết bản ghi');
  const badgeVal = record.role_category || record.category || (tableName === 'publications' ? (record.pub_type || record.type) : '') || record.resource_type || record.entry_type || record.project_status || record.phase || tableName;

  document.getElementById('detailModalTitle').textContent = titleVal;
  document.getElementById('detailModalCategoryBadge').textContent = tableName === 'demos_products' && badgeVal === record.project_status ? projectStatusLabel(badgeVal) : badgeVal;

  const tableRefEl = document.getElementById('detailModalTableRef');
  if (currentPortalMode === 'member') {
    tableRefEl.textContent = `Bảng dữ liệu: ${tableName}`;
    tableRefEl.classList.remove('hidden');
  } else {
    tableRefEl.classList.add('hidden');
  }

  const attrContainer = document.getElementById('detailModalAttributes');
  const isPeople = tableName === 'people';
  const isProject = tableName === 'demos_products';
  attrContainer.innerHTML = schema.map(col => {
    const val = record[col.name];
    if (isPeople && (col.name === 'title' || col.name === 'bio')) return '';
    if (isProject && (col.name === 'description' || col.name === 'results')) return '';
    if (isPeople && col.name === 'role_category') {
      if (!val && !record.title) return '';
      return `
      <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
        <div class="text-[11px] font-bold uppercase text-slate-500">${tr('Role', 'Vai trò')}</div>
        ${record.title ? `<div class="text-slate-900 font-medium mt-0.5 leading-relaxed">${escapeHtml(record.title)}</div>` : ''}
        ${val && val !== record.title ? `<span class="inline-block mt-1.5 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold">${escapeHtml(val)}</span>` : ''}
      </div>
    `;
    }
    if (val === undefined || val === null || val === '') return '';
    const shownVal = col.name === 'project_status' ? projectStatusLabel(val) : val;
    const label = escapeHtml(fieldLabel(tableName, col));
    if (col.type === 'image') {
      return `
        <div class="col-span-1 md:col-span-2 flex items-center gap-4 bg-slate-50 p-3 rounded-xl border border-slate-200">
          <div class="inline-flex items-center justify-center rounded-xl overflow-hidden border border-slate-300 bg-white shrink-0">
            <img src="${escapeHtml(val)}" alt="${label}" class="w-auto h-auto max-w-[140px] max-h-[110px] object-contain block" onerror="this.src='https://placehold.co/160x160/1e3d54/ffffff?text=ANIE'" />
          </div>
          <div>
            <div class="text-[11px] font-bold uppercase text-slate-400">${label}</div>
            <div class="text-sm font-extrabold text-slate-900 mt-0.5">${escapeHtml(titleVal)}</div>
          </div>
        </div>
      `;
    }
    if (col.type === 'video') {
      const cleanVideoLabel = col.name === 'video_url' ? 'Video Demo' : fieldLabel(tableName, col).replace(/\s*\(.*?\)\s*/g, '').trim();
      return `
        <div class="col-span-1 md:col-span-2 bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
          <div class="text-[11px] font-bold uppercase text-rose-700 flex items-center gap-1.5">
            <span>🎬 ${escapeHtml(cleanVideoLabel)}</span>
          </div>
          ${renderVideoPlayerHTML(val)}
        </div>
      `;
    }
    if (col.type === 'tags') {
      return `
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
          <div class="text-[11px] font-bold uppercase text-slate-500">${label}</div>
          <div class="flex flex-wrap gap-1.5 mt-1">${renderTagChips(val)}</div>
        </div>
      `;
    }
    if (col.type === 'multiselect') {
      return `
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
          <div class="text-[11px] font-bold uppercase text-slate-500">${label}</div>
          <div class="flex flex-wrap gap-1.5 mt-1">${splitMultiValue(val).map(t => `<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-900 border border-indigo-200">${escapeHtml(t)}</span>`).join('')}</div>
        </div>
      `;
    }
    if (col.type === 'url') {
      return `
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
          <div class="text-[11px] font-bold uppercase text-slate-500">${label}</div>
          <a href="${escapeHtml(safeHref(val))}" target="_blank" rel="noopener" class="text-indigo-700 font-semibold underline break-all mt-0.5 block">${escapeHtml(val)}</a>
        </div>
      `;
    }
    return `
      <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
        <div class="text-[11px] font-bold uppercase text-slate-500">${label}</div>
        <div class="text-slate-900 font-medium mt-0.5 whitespace-pre-line leading-relaxed">${escapeHtml(shownVal)}</div>
      </div>
    `;
  }).join('');

  // Extended Notes
  const notesEl = document.getElementById('detailModalRichNotes');
  const notesHeading = document.getElementById('detailNotesHeading');
  if (notesHeading) notesHeading.textContent = isPeople ? tr('About', 'Giới thiệu')
    : isProject ? tr('Project description', 'Mô tả dự án') : tr('Abstract', 'Tóm tắt (Abstract)');
  const resultsBlock = document.getElementById('detailResultsBlock');
  if (resultsBlock) {
    const showResults = isProject && Boolean(record.results && String(record.results).trim());
    resultsBlock.classList.toggle('hidden', !showResults);
    document.getElementById('detailModalResults').textContent = showResults ? record.results : '';
  }
  const fallbackNote = isProject
    ? (record.extended_notes || record.description || tr('No description yet.', 'Chưa có mô tả dự án.'))
    : isPeople
    ? (record.extended_notes || record.bio || tr('No introduction yet.', 'Chưa có phần giới thiệu.'))
    : (record.extended_notes || record.content || record.description || record.notes || record.bio || tr('No abstract yet.', 'Chưa có thuyết minh bổ sung.'));
  notesEl.textContent = fallbackNote;
  const notesInput = document.getElementById('detailExtendedNotesInput');
  if (notesInput) notesInput.value = record.extended_notes || fallbackNote;

  // Extra Images
  const extraImages = Array.isArray(record.extra_images) ? record.extra_images : [];
  const gallerySection = document.getElementById('detailGallerySection');
  const galleryContainer = document.getElementById('detailModalGallery');
  document.getElementById('detailGalleryCount').textContent = `${extraImages.length} ${tr(extraImages.length === 1 ? 'image' : 'images', 'hình ảnh')}`;

  if (extraImages.length === 0 && currentPortalMode !== 'member') {
    gallerySection.classList.add('hidden');
  } else {
    gallerySection.classList.remove('hidden');
    // Uniform 4:3 frames; the whole image is scaled to fit (no cropping) with rounded corners; click opens the full image. Long captions are clamped to 3 lines.
    galleryContainer.innerHTML = extraImages.length > 0 ? extraImages.map((img, idx) => `
      <div class="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col">
        <button type="button" onclick="openImageLightbox(${idx})" title="${tr('View full image', 'Xem ảnh đầy đủ')}"
          class="group relative flex items-center justify-center w-full aspect-[4/3] p-2.5 bg-slate-50 overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-600">
          <img src="${escapeHtml(img.url)}" alt="${escapeHtml(img.caption || '')}" loading="lazy"
            class="block max-w-full max-h-full w-auto h-auto rounded-lg shadow-sm group-hover:scale-[1.03] transition duration-300"
            onerror="this.src='https://placehold.co/400x300/e2e8f0/475569?text=Image'" />
          <span class="absolute bottom-2 right-2 p-1.5 rounded-lg bg-slate-900/60 text-white opacity-0 group-hover:opacity-100 transition" aria-hidden="true">
            <i data-lucide="maximize-2" class="w-3.5 h-3.5"></i>
          </span>
        </button>
        <div class="p-3 flex flex-col gap-1.5 flex-1">
          <p class="caption-clamp text-[11px] font-medium text-slate-700 leading-relaxed line-clamp-3 whitespace-pre-line">${escapeHtml(img.caption || tr('Illustration', 'Hình minh họa'))}</p>
          <div class="flex items-center justify-between gap-2 mt-auto">
            <button type="button" onclick="toggleCaption(this)" class="caption-more hidden text-[11px] font-bold text-teal-700 hover:underline">${tr('See more →', 'Xem thêm →')}</button>
            ${currentPortalMode === 'member' ? `<button onclick="removeDetailGalleryImage(${idx})" class="ml-auto text-[11px] text-rose-600 hover:underline font-bold">Xóa</button>` : ''}
          </div>
        </div>
      </div>
    `).join('') : `<div class="col-span-full text-center py-4 text-slate-400">Chưa có hình ảnh minh họa bổ sung nào.</div>`;
    revealCaptionToggles(galleryContainer);
  }

  // Extra Videos
  const extraVideos = Array.isArray(record.extra_videos) ? record.extra_videos : [];
  const videosSection = document.getElementById('detailVideosSection');
  const videosContainer = document.getElementById('detailModalVideos');
  document.getElementById('detailVideosCount').textContent = `${extraVideos.length} ${tr(extraVideos.length === 1 ? 'video' : 'videos', 'video')}`;

  if (extraVideos.length === 0 && currentPortalMode !== 'member') {
    videosSection.classList.add('hidden');
  } else {
    videosSection.classList.remove('hidden');
    videosContainer.innerHTML = extraVideos.length > 0 ? extraVideos.map((vid, idx) => `
      <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-col justify-between gap-2 md:col-span-2">
        ${renderVideoPlayerHTML(vid.url)}
        <div class="flex items-center justify-between gap-2 px-1">
          <span class="text-[11px] font-semibold text-slate-700">${escapeHtml(vid.caption || tr('Video', 'Video minh họa'))}</span>
          ${currentPortalMode === 'member' ? `<button onclick="removeDetailVideo(${idx})" class="text-[11px] text-rose-600 hover:underline font-bold shrink-0">Xóa</button>` : ''}
        </div>
      </div>
    `).join('') : `<div class="col-span-full text-center py-4 text-slate-400">Chưa có video bổ sung nào.</div>`;
  }

  // One "Supplementary materials" block holds both sub-sections
  const mediaSection = document.getElementById('detailMediaSection');
  if (mediaSection) {
    const showImages = !gallerySection.classList.contains('hidden');
    const showVideos = !videosSection.classList.contains('hidden');
    mediaSection.classList.toggle('hidden', !showImages && !showVideos);
    videosSection.classList.toggle('pt-4', showImages && showVideos);
    videosSection.classList.toggle('border-t', showImages && showVideos);
    videosSection.classList.toggle('border-slate-100', showImages && showVideos);
    const total = extraImages.length + extraVideos.length;
    document.getElementById('detailMediaCount').textContent = total ? `${total} ${tr(total === 1 ? 'item' : 'items', 'tư liệu')}` : '';
  }

  // Extra Links
  const extraLinks = Array.isArray(record.extra_links) ? record.extra_links : [];
  const linksSection = document.getElementById('detailLinksSection');
  const linksContainer = document.getElementById('detailModalLinks');
  document.getElementById('detailLinksCount').textContent = `${extraLinks.length} ${tr(extraLinks.length === 1 ? 'link' : 'links', 'liên kết')}`;

  if (extraLinks.length === 0 && currentPortalMode !== 'member') {
    linksSection.classList.add('hidden');
  } else {
    linksSection.classList.remove('hidden');
    linksContainer.innerHTML = extraLinks.length > 0 ? extraLinks.map((lnk, idx) => `
      <div class="p-3 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
        <a href="${escapeHtml(safeHref(lnk.url))}" target="_blank" rel="noopener" class="font-bold text-indigo-800 hover:underline truncate flex items-center gap-1.5">
          <span>🔗 ${escapeHtml(lnk.label)}</span>
        </a>
        ${currentPortalMode === 'member' ? `<button onclick="removeDetailExternalLink(${idx})" class="text-[11px] text-rose-600 hover:underline font-bold shrink-0">Xóa</button>` : ''}
      </div>
    `).join('') : `<div class="col-span-full text-center py-4 text-slate-400">Chưa có liên kết ngoài nào.</div>`;
  }

  // Strict separation: show editor panel ONLY in authenticated ANIE CMS mode
  const editorPanel = document.getElementById('detailMemberEditorPanel');
  const btnEditCore = document.getElementById('btnEditCoreFieldsInModal');
  if (currentPortalMode === 'member' && isMemberAuthenticated) {
    editorPanel.classList.remove('hidden');
    btnEditCore.classList.remove('hidden');
  } else {
    editorPanel.classList.add('hidden');
    btnEditCore.classList.add('hidden');
  }

  document.getElementById('itemDetailModal').classList.remove('hidden');
  lucide.createIcons();
}

// "See more" only appears on captions that are actually cut off.
function revealCaptionToggles(root) {
  requestAnimationFrame(() => root.querySelectorAll('.caption-clamp').forEach(p => {
    const btn = p.parentElement.querySelector('.caption-more');
    if (btn) btn.classList.toggle('hidden', p.scrollHeight <= p.clientHeight + 1);
  }));
}

function toggleCaption(btn) {
  const p = btn.closest('div').parentElement.querySelector('.caption-clamp');
  const expanded = p.classList.toggle('line-clamp-3') === false;
  btn.textContent = expanded ? tr('Show less', 'Thu gọn') : tr('See more →', 'Xem thêm →');
}

// Full-size image viewer for the detail gallery (Esc / click outside to close, ← → to browse).
function openImageLightbox(startIdx) {
  const record = (db[currentDetailTable] || [])[currentDetailIndex];
  const images = record && Array.isArray(record.extra_images) ? record.extra_images : [];
  if (!images.length) return;
  let idx = startIdx;
  closeImageLightbox();
  const box = document.createElement('div');
  box.id = 'imageLightbox';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.style.cssText = 'position:fixed;inset:0;z-index:70;background:rgba(15,23,42,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:1.25rem;gap:.75rem';
  const navBtn = 'p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition';
  box.innerHTML = `
    <button type="button" data-lb="close" class="${navBtn} absolute top-4 right-4" title="${tr('Close', 'Đóng')}"><i data-lucide="x" class="w-5 h-5"></i></button>
    ${images.length > 1 ? `
    <button type="button" data-lb="prev" class="${navBtn} absolute left-3 top-1/2 -translate-y-1/2" title="${tr('Previous', 'Ảnh trước')}"><i data-lucide="chevron-left" class="w-6 h-6"></i></button>
    <button type="button" data-lb="next" class="${navBtn} absolute right-3 top-1/2 -translate-y-1/2" title="${tr('Next', 'Ảnh sau')}"><i data-lucide="chevron-right" class="w-6 h-6"></i></button>` : ''}
    <img data-lb="img" alt="" style="max-width:min(92vw,1400px);max-height:78vh;object-fit:contain;border-radius:.75rem;background:#fff" />
    <div data-lb="cap" class="max-w-3xl max-h-[14vh] overflow-y-auto text-center text-sm text-slate-100 leading-relaxed whitespace-pre-line px-2"></div>
    <div data-lb="count" class="text-xs text-slate-400"></div>`;
  const show = () => {
    const img = images[idx];
    box.querySelector('[data-lb="img"]').src = img.url;
    box.querySelector('[data-lb="img"]').alt = img.caption || '';
    box.querySelector('[data-lb="cap"]').textContent = img.caption || '';
    box.querySelector('[data-lb="count"]').textContent = images.length > 1 ? `${idx + 1} / ${images.length}` : '';
  };
  const step = d => { idx = (idx + d + images.length) % images.length; show(); };
  box.addEventListener('click', e => {
    const act = e.target.closest('[data-lb]')?.dataset.lb;
    if (act === 'prev') step(-1);
    else if (act === 'next') step(1);
    else if (act === 'close' || e.target === box) closeImageLightbox();
  });
  box._onKey = e => {
    if (e.key === 'Escape') { e.stopPropagation(); closeImageLightbox(); }
    else if (e.key === 'ArrowLeft' && images.length > 1) step(-1);
    else if (e.key === 'ArrowRight' && images.length > 1) step(1);
  };
  document.addEventListener('keydown', box._onKey, true);
  document.body.appendChild(box);
  show();
  lucide.createIcons();
  box.querySelector('[data-lb="close"]').focus();
}

function closeImageLightbox() {
  const box = document.getElementById('imageLightbox');
  if (!box) return;
  document.removeEventListener('keydown', box._onKey, true);
  box.remove();
}

function closeItemDetailModal() {
  closeImageLightbox();
  document.getElementById('itemDetailModal').classList.add('hidden');
}

function openCoreRecordEditorFromDetail() {
  if (currentDetailTable === null || currentDetailIndex === null) return;
  const tbl = currentDetailTable;
  const idx = currentDetailIndex;
  closeItemDetailModal();
  openRecordModal(tbl, idx);
}

function saveDetailExtendedNotes(e) {
  e.preventDefault();
  const record = (db[currentDetailTable] || [])[currentDetailIndex];
  if (!record) return;
  record.extended_notes = document.getElementById('detailExtendedNotesInput').value;
  commitDatabase();
  openItemDetailModal(currentDetailTable, currentDetailIndex);
}

function addDetailGalleryImage(e) {
  e.preventDefault();
  const record = (db[currentDetailTable] || [])[currentDetailIndex];
  if (!record) return;
  const url = document.getElementById('newDetailImgUrl').value.trim();
  const caption = document.getElementById('newDetailImgCaption').value.trim();
  if (!url) return;
  if (!Array.isArray(record.extra_images)) record.extra_images = [];
  record.extra_images.push({ url, caption });
  document.getElementById('newDetailImgUrl').value = '';
  document.getElementById('newDetailImgCaption').value = '';
  commitDatabase();
  openItemDetailModal(currentDetailTable, currentDetailIndex);
}

function removeDetailGalleryImage(idx) {
  const record = (db[currentDetailTable] || [])[currentDetailIndex];
  if (!record || !Array.isArray(record.extra_images)) return;
  record.extra_images.splice(idx, 1);
  commitDatabase();
  openItemDetailModal(currentDetailTable, currentDetailIndex);
}

function addDetailVideo(e) {
  e.preventDefault();
  const record = (db[currentDetailTable] || [])[currentDetailIndex];
  if (!record) return;
  const url = document.getElementById('newDetailVideoUrl').value.trim();
  const caption = document.getElementById('newDetailVideoCaption').value.trim();
  if (!url) return;
  if (!Array.isArray(record.extra_videos)) record.extra_videos = [];
  record.extra_videos.push({ url, caption });
  document.getElementById('newDetailVideoUrl').value = '';
  document.getElementById('newDetailVideoCaption').value = '';
  const statusEl = document.getElementById('newDetailVideoStatus');
  if (statusEl) statusEl.textContent = 'Hỗ trợ YouTube, Vimeo, Drive, MP4';
  commitDatabase();
  openItemDetailModal(currentDetailTable, currentDetailIndex);
}

function removeDetailVideo(idx) {
  const record = (db[currentDetailTable] || [])[currentDetailIndex];
  if (!record || !Array.isArray(record.extra_videos)) return;
  record.extra_videos.splice(idx, 1);
  commitDatabase();
  openItemDetailModal(currentDetailTable, currentDetailIndex);
}

// Largest video the server accepts (MAX_VIDEO_MB in server.js): Cloudflare in front of the site refuses uploads over 100 MB.
const MAX_VIDEO_UPLOAD_MB = 95;

// The server converts an uploaded video in the background: ask every 3 s until it is ready. Returns { url } or { error }.
async function waitForVideoJob(jobId, statusEl) {
  const started = Date.now();
  while (Date.now() - started < 2 * 60 * 60 * 1000) {
    await new Promise(r => setTimeout(r, 3000));
    let res, result;
    try {
      res = await fetch(`${API_BASE}/api/upload-video/${encodeURIComponent(jobId)}`);
      result = await res.json().catch(() => ({}));
    } catch (e) { continue; } // network hiccup: ask again
    if (!res.ok) return { error: result.error || `HTTP ${res.status}` };
    if (result.status === 'done' && result.url) return { url: result.url };
    if (result.status === 'error') return { error: result.error || 'chuyển đổi thất bại' };
    if (statusEl) {
      const waited = Math.round((Date.now() - started) / 1000);
      statusEl.textContent = result.status === 'queued'
        ? `Đã tải lên, đang chờ tới lượt chuyển đổi… (${waited} giây)`
        : `Server đang chuyển đổi sang HLS, vui lòng chờ… (${waited} giây)`;
    }
  }
  return { error: 'quá thời gian chờ chuyển đổi' };
}

// High-capacity video upload (Server /api/upload-video with progress + fast IndexedDB fallback)
async function handleVideoFileUpload(fileInput, targetInputId, statusElId) {
  const file = fileInput.files && fileInput.files[0];
  if (!file) return;
  const statusEl = statusElId ? document.getElementById(statusElId) : null;
  const targetInput = document.getElementById(targetInputId);
  const sizeMB = file.size / (1024 * 1024);

  if (statusEl) {
    statusEl.textContent = `Đang tải video (${sizeMB.toFixed(1)} MB)...`;
    statusEl.className = 'text-[11px] font-semibold text-amber-700';
  }

  // 1. Try uploading to backend server (/api/upload-video) with live % progress & timeout
  let failReason = isServerConnected ? '' : 'chưa kết nối được server (/api/data không phản hồi JSON)';
  const tooBig = sizeMB > MAX_VIDEO_UPLOAD_MB;
  if (tooBig) {
    failReason = `video ${sizeMB.toFixed(0)} MB vượt giới hạn ${MAX_VIDEO_UPLOAD_MB} MB của server – hãy nén video hoặc đăng lên YouTube rồi dán link`;
  }
  if (isServerConnected && !tooBig) {
    const serverUrl = await new Promise((resolveUrl) => {
      const resolve = (url, reason) => { if (!url) failReason = reason || 'lỗi không xác định'; resolveUrl(url); };
      const xhr = new XMLHttpRequest();
      const formData = new FormData();
      formData.append('video', file);

      xhr.open('POST', `${API_BASE}/api/upload-video`, true);
      if (getAuthToken()) xhr.setRequestHeader('Authorization', 'Bearer ' + getAuthToken());
      xhr.timeout = 0; // FFmpeg → HLS conversion can take minutes

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && statusEl) {
          const pct = Math.round((evt.loaded / evt.total) * 100);
          statusEl.textContent = `Đang tải lên server: ${pct}% (${sizeMB.toFixed(1)} MB)...`;
        }
      };
      xhr.upload.onload = () => {
        if (statusEl) statusEl.textContent = 'Đang chuyển đổi sang HLS (FFmpeg), vui lòng chờ...';
      };

      xhr.onload = () => {
        let reason = `HTTP ${xhr.status}`;
        try {
          const ct = xhr.getResponseHeader('content-type') || '';
          if (ct.includes('application/json')) {
            const result = JSON.parse(xhr.responseText);
            if (xhr.status === 202 && result.success && result.jobId) { // accepted: converted in the background
              if (statusEl) statusEl.textContent = 'Đã tải lên, server đang chuyển đổi sang HLS…';
              waitForVideoJob(result.jobId, statusEl).then(({ url, error }) =>
                resolve(url ? (url.startsWith('http') ? url : `${API_BASE}${url}`) : null, error));
              return;
            }
            if (xhr.status >= 200 && xhr.status < 300 && result.success && result.url) {
              resolve(result.url.startsWith('http') ? result.url : `${API_BASE}${result.url}`);
              return;
            }
            if (result.error) reason = `${result.error} (HTTP ${xhr.status})`;
          } else if (xhr.status === 404) {
            reason = 'server chưa có /api/upload-video – cần restart/deploy bản code mới (HTTP 404)';
          } else if (xhr.status === 413) {
            reason = 'file vượt giới hạn dung lượng của máy chủ/proxy (HTTP 413)';
          }
        } catch (e) { /* fallback */ }
        resolve(null, reason);
      };

      xhr.onerror = () => resolve(null, 'mất kết nối khi tải lên (có thể file quá lớn hoặc server bị ngắt)');
      xhr.ontimeout = () => resolve(null, 'quá thời gian chờ');
      xhr.send(formData);
    });

    if (serverUrl) {
      if (targetInput) targetInput.value = serverUrl;
      if (statusEl) {
        statusEl.textContent = `✓ Đã chuyển sang HLS trên server (${sizeMB.toFixed(1)} MB gốc)`;
        statusEl.className = 'text-[11px] font-semibold text-emerald-700';
      }
      fileInput.value = '';
      return;
    }
  }

  // 2. Instant local playback via Blob URL + non-blocking IndexedDB persistence (with timeout)
  const mediaKey = `idb://video_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const blobUrl = URL.createObjectURL(file);
  inMemoryMediaMap[mediaKey] = blobUrl;

  if (statusEl) {
    statusEl.textContent = `Đang lưu vào bộ nhớ trình duyệt (${sizeMB.toFixed(1)} MB)...`;
  }

  const savedToIDB = await idbSetItem(mediaKey, file, 6000);
  if (savedToIDB) {
    if (targetInput) targetInput.value = mediaKey;
    if (statusEl) {
      statusEl.textContent = `⚠ Chỉ lưu cục bộ trên trình duyệt này (${sizeMB.toFixed(1)} MB) – không tải lên server được: ${failReason}`;
      statusEl.className = 'text-[11px] font-semibold text-amber-700';
      console.warn('[video upload] fallback to IndexedDB:', failReason);
    }
  } else {
    if (targetInput) targetInput.value = blobUrl;
    if (statusEl) {
      statusEl.textContent = `✓ Đã nạp phát ngay (${sizeMB.toFixed(1)} MB – chỉ phiên này)`;
      statusEl.className = 'text-[11px] font-semibold text-teal-700';
    }
  }
  fileInput.value = '';
}

function addDetailExternalLink(e) {
  e.preventDefault();
  const record = (db[currentDetailTable] || [])[currentDetailIndex];
  if (!record) return;
  const label = document.getElementById('newDetailLinkLabel').value.trim();
  const url = document.getElementById('newDetailLinkUrl').value.trim();
  if (!label || !url) return;
  if (!Array.isArray(record.extra_links)) record.extra_links = [];
  record.extra_links.push({ label, url });
  document.getElementById('newDetailLinkLabel').value = '';
  document.getElementById('newDetailLinkUrl').value = '';
  commitDatabase();
  openItemDetailModal(currentDetailTable, currentDetailIndex);
}

function removeDetailExternalLink(idx) {
  const record = (db[currentDetailTable] || [])[currentDetailIndex];
  if (!record || !Array.isArray(record.extra_links)) return;
  record.extra_links.splice(idx, 1);
  commitDatabase();
  openItemDetailModal(currentDetailTable, currentDetailIndex);
}

function handleImageFileUpload(fileInput, targetInputId, previewImgId) {
  const file = fileInput.files && fileInput.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function (evt) {
    const img = new Image();
    img.onload = function () {
      const canvas = document.createElement('canvas');
      const maxDim = 560;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      const targetInput = document.getElementById(targetInputId);
      if (targetInput) targetInput.value = dataUrl;
      const previewImg = document.getElementById(previewImgId);
      if (previewImg) previewImg.src = dataUrl;
    };
    img.src = evt.target.result;
  };
  reader.readAsDataURL(file);
}

// ==========================================
// RECORD ADD / EDIT / DELETE (INDEX-BASED, NO ID)
// ==========================================
// `prefill`: starting values for a new record (used when an admin adds a partner from a collaboration request)
function openRecordModal(tableName, rowIndex = null, prefill = null) {
  editingTable = tableName;
  editingRecordIndex = rowIndex;
  if (!Array.isArray(TABLE_SCHEMAS[tableName]) || TABLE_SCHEMAS[tableName].length === 0) {
    TABLE_SCHEMAS[tableName] = JSON.parse(JSON.stringify(DEFAULT_TABLE_SCHEMAS[tableName] || []));
  }
  if (!Array.isArray(db[tableName])) {
    db[tableName] = [];
  }
  const schema = (TABLE_SCHEMAS[tableName] || []).filter(f => f.name.toLowerCase() !== 'id');
  const record = (rowIndex !== null && rowIndex !== undefined) ? (db[tableName] || [])[rowIndex] : (prefill || {});

  document.getElementById('recordModalTitle').textContent = (rowIndex !== null && rowIndex !== undefined)
    ? `Cập nhật bản ghi trong [${tableName}]`
    : `Thêm bản ghi mới vào [${tableName}]`;

  const fieldsContainer = document.getElementById('recordFormFields');
  const titleField = tableName === 'people' ? schema.find(f => f.name === 'title') : null;
  const mergeTitle = Boolean(titleField && schema.some(f => f.name === 'role_category'));
  fieldsContainer.innerHTML = schema.map(field => {
    const val = record && record[field.name] !== undefined ? record[field.name] : (field.defaultValue || '');
    if (mergeTitle && field.name === 'title') return '';
    if (mergeTitle && field.name === 'role_category') {
      const titleVal = record && record.title !== undefined ? record.title : (titleField.defaultValue || '');
      return `
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <label class="font-bold text-slate-700 block">Vai trò</label>
          <select name="role_category" class="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white">
            ${(field.options || []).map(opt => `<option value="${escapeHtml(opt)}" ${val === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
          </select>
          <input name="title" type="text" value="${escapeHtml(titleVal)}" ${titleField.required ? 'required' : ''}
            placeholder="Chức danh cụ thể, VD: Đồng Trưởng nhóm nghiên cứu ANIE"
            class="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white" />
          <p class="text-[11px] text-slate-500">Nhóm vai trò dùng để sắp xếp trên trang Team; chức danh hiển thị dưới tên thành viên.</p>
        </div>
      `;
    }
    if (field.type === 'select') {
      return `
        <div>
          <label class="font-bold text-slate-700 block mb-1">${escapeHtml(field.label)}</label>
          <select name="${escapeHtml(field.name)}" class="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white">
            ${(field.options || []).map(opt => `<option value="${escapeHtml(opt)}" ${val === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
          </select>
        </div>
      `;
    }
    if (field.type === 'tags') {
      const suggestions = [...new Set((db[tableName] || []).flatMap(r => splitMultiValue(r && r[field.name])))].sort();
      return `
        <div data-tags-field="${escapeHtml(field.name)}" data-required="${field.required ? '1' : ''}" data-label="${escapeHtml(field.label)}">
          <label class="font-bold text-slate-700 block mb-1">${escapeHtml(field.label)}
            <span class="font-normal text-slate-400">(gõ từ khóa rồi nhấn Enter hoặc dấu phẩy)</span></label>
          <div class="tag-input flex flex-wrap items-center gap-1.5 p-2 rounded-lg border border-slate-300 bg-white cursor-text focus-within:border-teal-600 focus-within:ring-2 focus-within:ring-teal-600/20"
            onclick="this.querySelector('input[type=text]').focus()">
            <span class="tag-chips contents">${splitMultiValue(val).map(tagChipEditHTML).join('')}</span>
            <input type="text" list="tagsuggest_${escapeHtml(field.name)}" placeholder="VD: Dyslexia, Eye-tracking…"
              onkeydown="handleTagKey(event)" onblur="commitTagInput(this)"
              class="flex-1 min-w-[10rem] px-1 py-1 text-xs outline-none bg-transparent" />
            <input type="hidden" name="${escapeHtml(field.name)}" value="${escapeHtml(splitMultiValue(val).join(', '))}" />
          </div>
          <datalist id="tagsuggest_${escapeHtml(field.name)}">${suggestions.map(t => `<option value="${escapeHtml(t)}"></option>`).join('')}</datalist>
        </div>
      `;
    }
    if (field.type === 'multiselect') {
      const chosen = splitMultiValue(val);
      const opts = [...new Set([...(field.options || []), ...chosen])];
      return `
        <div data-multiselect="${escapeHtml(field.name)}" data-required="${field.required ? '1' : ''}" data-label="${escapeHtml(field.label)}">
          <label class="font-bold text-slate-700 block mb-1">${escapeHtml(field.label)} <span class="font-normal text-slate-400">(chọn một hoặc nhiều)</span></label>
          <div class="flex flex-wrap gap-2 p-2 rounded-lg border border-slate-300 bg-white">
            ${opts.map(opt => `
              <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-200 bg-slate-50 hover:bg-indigo-50 cursor-pointer">
                <input type="checkbox" name="${escapeHtml(field.name)}" value="${escapeHtml(opt)}" ${chosen.includes(opt) ? 'checked' : ''} class="accent-indigo-700" />
                <span>${escapeHtml(opt)}</span>
              </label>`).join('')}
          </div>
        </div>
      `;
    }
    if (field.type === 'textarea') {
      return `
        <div>
          <label class="font-bold text-slate-700 block mb-1">${escapeHtml(field.label)}</label>
          <textarea name="${escapeHtml(field.name)}" rows="3" ${field.required ? 'required' : ''} class="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white">${escapeHtml(val)}</textarea>
        </div>
      `;
    }
    if (field.type === 'image') {
      const inputId = `img_input_${field.name}`;
      const previewId = `img_prev_${field.name}`;
      const previewSrc = val || 'https://placehold.co/160x160/1e3d54/ffffff?text=Image';
      return `
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <label class="font-bold text-slate-700 block">${escapeHtml(field.label)}</label>
          <div class="flex items-center gap-3">
            <div class="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white overflow-hidden shrink-0">
              <img id="${escapeHtml(previewId)}" src="${escapeHtml(previewSrc)}" alt="Preview" class="w-auto h-auto max-w-[84px] max-h-[72px] object-contain block" />
            </div>
            <div class="flex-1 space-y-1.5">
              <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-900 hover:bg-indigo-800 text-white font-semibold cursor-pointer text-xs">
                <span>📁 Chọn ảnh từ máy tính</span>
                <input type="file" accept="image/*" class="hidden" data-target="${escapeHtml(inputId)}" data-preview="${escapeHtml(previewId)}" onchange="handleImageFileUpload(this, this.dataset.target, this.dataset.preview)" />
              </label>
              <input id="${escapeHtml(inputId)}" name="${escapeHtml(field.name)}" type="text" value="${escapeHtml(val)}" placeholder="Hoặc dán đường dẫn URL hình ảnh..." data-preview="${escapeHtml(previewId)}" oninput="document.getElementById(this.dataset.preview).src = this.value || 'https://placehold.co/160x160/1e3d54/ffffff?text=Image'" class="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white text-[11px]" />
            </div>
          </div>
        </div>
      `;
    }
    if (field.type === 'video') {
      const inputId = `vid_input_${field.name}`;
      const statusId = `vid_status_${field.name}`;
      return `
        <div class="p-3 rounded-xl bg-rose-50/50 border border-rose-200 space-y-2">
          <label class="font-bold text-slate-700 block">🎬 ${escapeHtml(field.label)}</label>
          <div class="flex flex-wrap items-center gap-2">
            <label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-semibold cursor-pointer text-xs">
              <span>🎬 Chọn file video từ máy</span>
              <input type="file" accept="video/mp4,video/webm,video/ogg,video/quicktime" class="hidden" data-target="${escapeHtml(inputId)}" data-status="${escapeHtml(statusId)}" onchange="handleVideoFileUpload(this, this.dataset.target, this.dataset.status)" />
            </label>
            <span id="${escapeHtml(statusId)}" class="text-[11px] text-slate-500">Hỗ trợ YouTube, Vimeo, Drive, MP4</span>
          </div>
          <input id="${escapeHtml(inputId)}" name="${escapeHtml(field.name)}" type="text" value="${escapeHtml(val)}" placeholder="Hoặc dán link YouTube, Vimeo, Google Drive, hay URL (.mp4)..." class="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white text-[11px] font-mono" />
        </div>
      `;
    }
    return `
      <div>
        <label class="font-bold text-slate-700 block mb-1">${escapeHtml(field.label)}</label>
        <input name="${escapeHtml(field.name)}" type="${field.type === 'number' ? 'number' : (field.type === 'date' ? 'date' : 'text')}" value="${escapeHtml(val)}" ${field.required ? 'required' : ''} class="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white" />
      </div>
    `;
  }).join('') + (tableName === 'publications' ? renderPublicationExtrasForm(record || {}) : '');

  document.getElementById('recordModal').classList.remove('hidden');
  lucide.createIcons();
}

// Publications: abstract (saved as extended_notes) and related links (saved as extra_links) in the add/edit form,
// the same data the detail window shows under "Tóm tắt" and "Các đường dẫn liên quan".
function escapeAttr(v) {
  return escapeHtml(v);
}

// Keyword tag input (field type "tags"): Enter / comma adds a tag, Backspace on an empty box removes the last one.
function tagChipEditHTML(tag) {
  return `<span class="tag-chip inline-flex items-center gap-1 ${TAG_CHIP_CLASS}" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}<button type="button"
    onclick="event.stopPropagation(); removeTagChip(this)" class="text-teal-600 hover:text-rose-600 leading-none" title="Xóa">×</button></span>`;
}

function syncTagHidden(box) {
  const tags = [...box.querySelectorAll('.tag-chip')].map(c => c.dataset.tag);
  box.querySelector('input[type=hidden]').value = tags.join(', ');
}

function commitTagInput(input) {
  if (!input) return;
  const box = input.closest('.tag-input');
  const existing = [...box.querySelectorAll('.tag-chip')].map(c => c.dataset.tag.toLowerCase());
  input.value.split(',').map(t => t.trim()).filter(Boolean).forEach(tag => {
    if (existing.includes(tag.toLowerCase())) return;
    existing.push(tag.toLowerCase());
    box.querySelector('.tag-chips').insertAdjacentHTML('beforeend', tagChipEditHTML(tag));
  });
  input.value = '';
  syncTagHidden(box);
}

function handleTagKey(e) {
  const input = e.target;
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault();
    commitTagInput(input);
  } else if (e.key === 'Backspace' && input.value === '') {
    const chips = input.closest('.tag-input').querySelectorAll('.tag-chip');
    if (chips.length) { chips[chips.length - 1].remove(); syncTagHidden(input.closest('.tag-input')); }
  }
}

function removeTagChip(btn) {
  const box = btn.closest('.tag-input');
  btn.closest('.tag-chip').remove();
  syncTagHidden(box);
}

function recordLinkRowHTML(label = '', url = '') {
  return `
    <div class="record-link-row grid grid-cols-1 sm:grid-cols-[1fr_1.4fr_auto] gap-2 items-center">
      <input type="text" data-link="label" value="${escapeAttr(label)}" placeholder="Tên hiển thị, VD: Paper DOI / Dataset / GitHub"
        class="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white" />
      <input type="url" data-link="url" value="${escapeAttr(url)}" placeholder="https://..."
        class="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-[11px]" />
      <button type="button" onclick="this.closest('.record-link-row').remove()" title="Xóa đường dẫn"
        class="px-2.5 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold">✕</button>
    </div>`;
}

function addRecordLinkRow() {
  const list = document.getElementById('recordLinksList');
  if (list) list.insertAdjacentHTML('beforeend', recordLinkRowHTML());
}

function renderPublicationExtrasForm(record) {
  const links = Array.isArray(record.extra_links) ? record.extra_links : [];
  const abstract = record.extended_notes || '';
  return `
    <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
      <label class="font-bold text-slate-700 block">Tóm tắt (Abstract)</label>
      <textarea name="__abstract" rows="5" placeholder="Tóm tắt nội dung công bố: mục tiêu, phương pháp, kết quả chính..."
        class="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white leading-relaxed">${escapeAttr(abstract)}</textarea>
    </div>
    <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
      <label class="font-bold text-slate-700 block">Các đường dẫn liên quan
        <span class="font-normal text-slate-500">(bài báo/DOI, dataset, mã nguồn GitHub, demo, tài liệu, Google Drive…)</span></label>
      <div id="recordLinksList" class="space-y-2">${links.map(l => recordLinkRowHTML(l.label, l.url)).join('')}</div>
      <button type="button" onclick="addRecordLinkRow()"
        class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-amber-50 text-amber-800 border border-amber-300 font-semibold">
        <i data-lucide="link-2" class="w-3.5 h-3.5"></i> Thêm đường dẫn
      </button>
    </div>`;
}

// Returns { links } or { error } – rows with neither field filled are ignored.
function readRecordLinkRows() {
  const links = [];
  for (const row of document.querySelectorAll('#recordLinksList .record-link-row')) {
    const label = row.querySelector('[data-link="label"]').value.trim();
    const url = row.querySelector('[data-link="url"]').value.trim();
    if (!label && !url) continue;
    if (!/^https?:\/\/\S+$/i.test(url)) return { error: `Đường dẫn "${label || url}" phải bắt đầu bằng http:// hoặc https://` };
    links.push({ label: label || url, url });
  }
  return { links };
}

function closeRecordModal() {
  document.getElementById('recordModal').classList.add('hidden');
  editingRecordIndex = null;
  editingTable = null;
}

function saveRecordForm(e) {
  e.preventDefault();
  if (!Array.isArray(db[editingTable])) {
    db[editingTable] = [];
  }
  const formData = new FormData(e.target);
  const schema = (TABLE_SCHEMAS[editingTable] || []).filter(f => f.name.toLowerCase() !== 'id');
  const payload = {};

  for (const field of schema) {
    if (field.type === 'tags') {
      const box = e.target.querySelector(`[data-tags-field="${CSS.escape(field.name)}"]`);
      if (box) commitTagInput(box.querySelector('input[type=text]'));
      const tags = splitMultiValue(box ? box.querySelector('input[type=hidden]').value : formData.get(field.name)); // read after committing typed text
      if (field.required && tags.length === 0) {
        alert(`Vui lòng nhập ít nhất một từ khóa cho "${field.label}".`);
        return;
      }
      payload[field.name] = tags.join(', ');
      continue;
    }
    if (field.type === 'multiselect') {
      const picked = formData.getAll(field.name);
      if (field.required && picked.length === 0) {
        alert(`Vui lòng chọn ít nhất một giá trị cho "${field.label}".`);
        return;
      }
      payload[field.name] = picked.join(', ');
      continue;
    }
    payload[field.name] = field.type === 'number'
      ? Number(formData.get(field.name) || 0)
      : formData.get(field.name);
  }

  if (editingTable === 'publications' && document.getElementById('recordLinksList')) {
    const { links, error } = readRecordLinkRows();
    if (error) { alert(error); return; }
    payload.extended_notes = String(formData.get('__abstract') || '').trim();
    payload.extra_links = links;
  }

  if (editingRecordIndex !== null && editingRecordIndex !== undefined && db[editingTable][editingRecordIndex]) {
    db[editingTable][editingRecordIndex] = { ...db[editingTable][editingRecordIndex], ...payload };
  } else {
    db[editingTable].push({ ...payload });
  }

  commitDatabase();
  closeRecordModal();
}

// Copies a record (all fields, images, videos and links) right below the original, then opens it for editing.
function duplicateRecord(tableName, rowIndex) {
  const rows = db[tableName];
  if (!Array.isArray(rows) || !rows[rowIndex]) return;
  const copy = JSON.parse(JSON.stringify(rows[rowIndex]));
  // Mark the title/name so the copy is easy to tell apart (and to rename)
  const schema = (TABLE_SCHEMAS[tableName] || []).filter(c => c.name.toLowerCase() !== 'id');
  const titleCol = schema.find(c => ['name', 'title'].includes(c.name)) || schema.find(c => c.type === 'text');
  if (titleCol && typeof copy[titleCol.name] === 'string' && copy[titleCol.name].trim()) {
    copy[titleCol.name] = copy[titleCol.name].trim() + ' (bản sao)';
  }
  rows.splice(rowIndex + 1, 0, copy);
  commitDatabase();
  openRecordModal(tableName, rowIndex + 1);
}

function deleteRecord(tableName, rowIndex) {
  if (!Array.isArray(db[tableName])) return;
  db[tableName].splice(rowIndex, 1);
  commitDatabase();
}

async function submitQuickPartnerForm(e) {
  e.preventDefault();
  const form = e.target;
  const payload = {
    name: document.getElementById('quickPartnerName').value.trim(),
    spec: document.getElementById('quickPartnerSpec').value,
    contact: document.getElementById('quickPartnerScale').value.trim(),
    notes: document.getElementById('quickPartnerNotes').value.trim()
  };
  const btn = form.querySelector('button[type="submit"]');
  const fb = document.getElementById('partnerSubmitFeedback');
  const showFeedback = (msg, ok) => {
    if (!fb) return;
    fb.textContent = msg;
    fb.className = 'text-xs font-semibold rounded-lg p-2.5 text-center border ' +
      (ok ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-rose-700 bg-rose-50 border-rose-200');
    setTimeout(() => fb.classList.add('hidden'), 5000);
  };
  if (btn) btn.disabled = true;
  try {
    const res = await fetch(`${API_BASE}/api/partner-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok || !result.success) throw new Error(result.error || `HTTP ${res.status}`);
    // The request goes to the admins only (CMS → Quản trị); it is not published on the page.
    form.reset();
    showFeedback(tr('Thank you! Your request has been sent to the ANIE team, who will get back to you.',
      'Đã gửi yêu cầu tới nhóm ANIE. Chúng tôi sẽ liên hệ lại với bạn. Xin cảm ơn!'), true);
  } catch (err) {
    showFeedback(tr('Could not send: ', 'Không gửi được: ') + err.message, false);
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ==========================================
// MULTI-FORMAT EXPORT (EXCEL / CSV / JSON - NO ID)
// ==========================================
function toggleExportMenu(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById('exportDropdownMenu');
  if (menu) menu.classList.toggle('hidden');
}

document.addEventListener('click', (e) => {
  const wrapper = document.getElementById('exportDropdownWrapper');
  const menu = document.getElementById('exportDropdownMenu');
  if (wrapper && menu && !wrapper.contains(e.target)) {
    menu.classList.add('hidden');
  }
});

function exportDataFormat(format) {
  const menu = document.getElementById('exportDropdownMenu');
  if (menu) menu.classList.add('hidden');

  if (format === 'json') exportDatabaseJSON();
  else if (format === 'csv') exportCurrentTableCSV();
  else if (format === 'excel') exportAllTablesExcel();
}

function exportDatabaseJSON() {
  stripIdFromAllTables();
  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(db, null, 2));
  const dlAnchor = document.createElement('a');
  dlAnchor.setAttribute('href', dataStr);
  dlAnchor.setAttribute('download', 'anie_cms_database.json');
  document.body.appendChild(dlAnchor);
  dlAnchor.click();
  dlAnchor.remove();
}

function exportCurrentTableCSV() {
  stripIdFromAllTables();
  const tableName = currentCMSTable || 'people';
  const schema = (TABLE_SCHEMAS[tableName] || []).filter(c => c.name.toLowerCase() !== 'id');
  const rows = db[tableName] || [];

  const headers = schema.map(c => c.label || c.name);
  const keys = schema.map(c => c.name);

  const escapeCSV = (val) => {
    if (val === null || val === undefined) return '""';
    return `"${String(val).replace(/"/g, '""')}"`;
  };

  const csvLines = [
    headers.map(escapeCSV).join(','),
    ...rows.map(row => keys.map(k => escapeCSV(row[k])).join(','))
  ];

  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const dlAnchor = document.createElement('a');
  dlAnchor.href = url;
  dlAnchor.setAttribute('download', `anie_${tableName}_export.csv`);
  document.body.appendChild(dlAnchor);
  dlAnchor.click();
  dlAnchor.remove();
  URL.revokeObjectURL(url);
}

function exportAllTablesExcel() {
  stripIdFromAllTables();
  const escapeXml = (unsafe) => {
    if (unsafe === null || unsafe === undefined) return '';
    return String(unsafe)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  };

  const worksheetsXml = Object.keys(TABLE_SCHEMAS).map(tableName => {
    const schema = (TABLE_SCHEMAS[tableName] || []).filter(c => c.name.toLowerCase() !== 'id');
    const rows = db[tableName] || [];
    const sheetName = tableName.substring(0, 31);

    const headerCells = schema.map(c => c.label || c.name)
      .map(h => `<Cell ss:StyleID="sHeader"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`)
      .join('');

    const dataRows = rows.map(row => {
      const colCells = schema.map(c => {
        const val = row[c.name] !== undefined && row[c.name] !== null ? row[c.name] : '';
        const isNum = c.type === 'number' && !isNaN(Number(val)) && val !== '';
        return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${escapeXml(val)}</Data></Cell>`;
      }).join('');
      return `<Row>${colCells}</Row>`;
    }).join('');

    return `
      <Worksheet ss:Name="${escapeXml(sheetName)}">
        <Table>
          <Row>${headerCells}</Row>
          ${dataRows}
        </Table>
      </Worksheet>
    `;
  }).join('');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Top" ss:WrapText="1"/>
   <Font ss:FontName="Arial" ss:Size="10"/>
  </Style>
  <Style ss:ID="sHeader">
   <Font ss:FontName="Arial" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E3D54" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 ${worksheetsXml}
</Workbook>`;

  const blob = new Blob([workbookXml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const dlAnchor = document.createElement('a');
  dlAnchor.href = url;
  dlAnchor.setAttribute('download', 'anie_cms_database.xls');
  document.body.appendChild(dlAnchor);
  dlAnchor.click();
  dlAnchor.remove();
  URL.revokeObjectURL(url);
}

function resetDatabaseToSeed() {
  TABLE_SCHEMAS = JSON.parse(JSON.stringify(DEFAULT_TABLE_SCHEMAS));
  db = JSON.parse(JSON.stringify(INITIAL_SEED_DB));
  stripIdFromAllTables();
  commitSchemas();
}

// ==========================================
// HEADER RIGHT LOGOS MANAGEMENT (FIT & UET - SERVER API + URL INPUT + LOCAL FALLBACK)
// ==========================================
const HEADER_LOGO_KEY_1 = 'anie_header_right_logo_1';
const HEADER_LOGO_KEY_2 = 'anie_header_right_logo_2';
const API_BASE_URL = window.location.origin;

function showLogoFeedback(msg, ok = true) {
  const banner = document.getElementById('logoFeedbackBanner');
  if (!banner) return;
  banner.textContent = msg;
  banner.className = `px-3 py-1.5 rounded-lg border font-bold text-xs ${ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`;
  setTimeout(() => banner.classList.add('hidden'), 3500);
}

async function applySavedHeaderLogos() {
  let logo1Url = null;
  let logo2Url = null;

  if (isServerConnected) {
    try {
      const response = await fetch(`${API_BASE_URL}/api/data`);
      const contentType = response.headers.get('content-type') || '';
      if (response.ok && contentType.includes('application/json')) {
        const result = await response.json();
        if (result.success && result.settings) {
          logo1Url = result.settings.logo1_url;
          logo2Url = result.settings.logo2_url;
        }
      }
    } catch (err) {
      // Fallback to localStorage
    }
  }

  if (!logo1Url) logo1Url = localStorage.getItem(HEADER_LOGO_KEY_1);
  if (!logo2Url) logo2Url = localStorage.getItem(HEADER_LOGO_KEY_2);

  const img1 = document.getElementById('headerRightLogo1');
  const svg1 = document.getElementById('headerRightSvg1');
  const img2 = document.getElementById('headerRightLogo2');
  const svg2 = document.getElementById('headerRightSvg2');

  if (logo1Url && img1 && svg1) {
    img1.src = (logo1Url.startsWith('http') || logo1Url.startsWith('data:')) ? logo1Url : `${API_BASE_URL}${logo1Url}`;
    img1.classList.remove('hidden');
    svg1.classList.add('hidden');
  } else if (img1 && svg1) {
    img1.classList.add('hidden');
    svg1.classList.remove('hidden');
  }

  if (logo2Url && img2 && svg2) {
    img2.src = (logo2Url.startsWith('http') || logo2Url.startsWith('data:')) ? logo2Url : `${API_BASE_URL}${logo2Url}`;
    img2.classList.remove('hidden');
    svg2.classList.add('hidden');
  } else if (img2 && svg2) {
    img2.classList.add('hidden');
    svg2.classList.remove('hidden');
  }

  const input1 = document.getElementById('logo1UrlInput');
  const input2 = document.getElementById('logo2UrlInput');

  if (input1 && logo1Url) {
    input1.value = logo1Url.startsWith('http') ? logo1Url : '';
    previewLogoUrl(1, logo1Url);
  }

  if (input2 && logo2Url) {
    input2.value = logo2Url.startsWith('http') ? logo2Url : '';
    previewLogoUrl(2, logo2Url);
  }
}

function saveLogoFileLocally(file, slot) {
  const reader = new FileReader();
  reader.onload = function (evt) {
    const dataUrl = evt.target.result;
    const key = slot === 1 ? HEADER_LOGO_KEY_1 : HEADER_LOGO_KEY_2;
    localStorage.setItem(key, dataUrl);
    previewLogoUrl(slot, dataUrl);
    applySavedHeaderLogos();
    showLogoFeedback(`Logo ${slot} đã được tải lên và hiển thị thành công!`);
  };
  reader.readAsDataURL(file);
}

async function uploadHeaderLogo(fileInput, slot) {
  const file = fileInput.files && fileInput.files[0];
  if (!file) return;

  if (!isServerConnected) {
    saveLogoFileLocally(file, slot);
    return;
  }

  const formData = new FormData();
  formData.append('logo', file);
  formData.append('slot', slot);

  try {
    const response = await fetch(`${API_BASE_URL}/api/upload-logo`, {
      method: 'POST',
      body: formData
    });

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error('Upload API returned non-JSON response');
    }

    const result = await response.json();
    if (response.status === 400 || response.status === 413) { // file refused by the server (type / size): say why
      fileInput.value = '';
      showLogoFeedback(result.error || 'Không tải lên được logo', false);
      return;
    }
    if (!response.ok) throw new Error('HTTP ' + response.status);

    if (result.success) {
      const settingKey = slot === 1 ? 'logo1_url' : 'logo2_url';
      await fetch(`${API_BASE_URL}/api/settings/${settingKey}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: result.url })
      });

      const reader = new FileReader();
      reader.onload = function (evt) {
        const key = slot === 1 ? HEADER_LOGO_KEY_1 : HEADER_LOGO_KEY_2;
        localStorage.setItem(key, evt.target.result);

        const inputId = slot === 1 ? 'logo1UrlInput' : 'logo2UrlInput';
        const input = document.getElementById(inputId);
        if (input) {
          input.value = result.url.startsWith('http') ? result.url : `${API_BASE_URL}${result.url}`;
          previewLogoUrl(slot, evt.target.result);
        }
      };
      reader.readAsDataURL(file);

      await applySavedHeaderLogos();
      showLogoFeedback('Logo đã được tải lên thành công!');
    } else {
      saveLogoFileLocally(file, slot);
    }
  } catch (err) {
    saveLogoFileLocally(file, slot);
  }
}

function previewLogoUrl(slot, fallbackDataUrl = null) {
  const inputId = slot === 1 ? 'logo1UrlInput' : 'logo2UrlInput';
  const previewId = slot === 1 ? 'logo1Preview' : 'logo2Preview';
  const inputEl = document.getElementById(inputId);
  const url = inputEl ? inputEl.value.trim() : '';
  const preview = document.getElementById(previewId);
  if (!preview) return;

  if (url && url !== '') {
    preview.src = url;
  } else if (fallbackDataUrl) {
    preview.src = fallbackDataUrl;
  } else {
    const stored = localStorage.getItem(slot === 1 ? HEADER_LOGO_KEY_1 : HEADER_LOGO_KEY_2);
    preview.src = stored || (slot === 1 ? 'https://placehold.co/40x40/e2e8f0/64748b?text=Logo1' : 'https://placehold.co/40x40/e2e8f0/64748b?text=Logo2');
  }
}

async function saveLogoUrl(slot) {
  const inputId = slot === 1 ? 'logo1UrlInput' : 'logo2UrlInput';
  const url = document.getElementById(inputId).value.trim();
  const settingKey = slot === 1 ? 'logo1_url' : 'logo2_url';

  if (!url || url === '') {
    showLogoFeedback('Vui lòng nhập URL hình ảnh!');
    return;
  }

  const key = slot === 1 ? HEADER_LOGO_KEY_1 : HEADER_LOGO_KEY_2;
  localStorage.setItem(key, url);

  if (isServerConnected) {
    try {
      await fetch(`${API_BASE_URL}/api/settings/${settingKey}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: url })
      });
    } catch (err) {
      // Fallback to localStorage
    }
  }

  await applySavedHeaderLogos();
  showLogoFeedback(`Logo ${slot} đã được lưu thành công!`);
}

async function resetHeaderLogos() {
  if (isServerConnected) {
    try {
      await fetch(`${API_BASE_URL}/api/logo/1`, { method: 'DELETE' });
      await fetch(`${API_BASE_URL}/api/logo/2`, { method: 'DELETE' });
    } catch (err) {
      // Ignore server error
    }
  }

  localStorage.removeItem(HEADER_LOGO_KEY_1);
  localStorage.removeItem(HEADER_LOGO_KEY_2);

  const input1 = document.getElementById('logo1UrlInput');
  const input2 = document.getElementById('logo2UrlInput');
  if (input1) input1.value = '';
  if (input2) input2.value = '';
  previewLogoUrl(1);
  previewLogoUrl(2);

  await applySavedHeaderLogos();
  showLogoFeedback('Đã khôi phục Logo mặc định!');
}

// Initialize Portal (public page: on load; CMS page: after a successful login)
async function initPortal() {
  // Open the section named in the address before data loads (no flash of the home page).
  const isPublic = window.ANIE_PAGE !== 'cms';
  const memberPath = DETAIL_PATH_RE.test(window.location.pathname);
  const section = isPublic ? sectionFromLocation() : 'home';
  if (section !== 'home') {
    if (!memberPath) window.history.replaceState(null, '', SECTION_PATHS[section]); // tidy up #hash / alias links
    switchSection(section, { updateUrl: false });
  }
  await loadFromServer();
  await applySavedHeaderLogos();
  renderAllSections();
  renderCMSTable();
  renderCMSTableCountCards();
  if (isPublic && memberPath) routeFromLocation(); // detail pages need the data first
}
if (window.ANIE_PAGE !== 'cms') window.addEventListener('DOMContentLoaded', initPortal);
