// 通用语义词典：档案路径 ↔ 中英文同义词。
// 单表单字段的 key 是完整档案路径（basic.ethnicity）；重复区块字段的 key 是“集合.字段”（education.school）。
import type { DictName } from '../normalize/dicts';
import { guessSection } from './sections';
import type { RecordCollection, Sensitivity } from '../profile/types';

export type ValueType =
  | 'text'
  | 'enum'
  | 'date'
  | 'date-or-present'
  | 'period' // 起止（date-range 控件）
  | 'region'
  | 'number'
  | 'years' // 学制
  | 'longtext'
  | 'major-category'
  | 'school'
  | 'has-level' // 是否涉及该段学历
  | 'derived-highest-level'
  | 'derived-highest-region'
  | 'certificate' // 分类弹窗中的证书名
  | 'regions' // 多个地区（期望城市）
  | 'salary' // 期望薪资（下限和上限合在一栏）
  | 'skill' // 技能名称（弹窗按名称查找）
  | 'manual';

export interface PathRule {
  key: string;
  scope: 'single' | RecordCollection;
  synonyms: string[]; // 标签完全相等（规整后）
  keywords?: string[]; // 额外的包含关键词（用于冲突检测，不单独构成高分）
  exclude?: string[]; // 标签含这些词时视为冲突（−50）
  sections?: string[]; // 区块标题关键词
  idHints?: string[]; // id/name 语义
  valueType: ValueType;
  dict?: DictName;
  sensitivity: Sensitivity;
  dependency?: boolean;
  manualNote?: string;
}

const BASIC_SECTIONS = ['基本信息', '个人信息', '基本资料', '个人资料', '基础信息', '报名信息'];
const CONTACT_SECTIONS = [...BASIC_SECTIONS, '联系方式', '联系信息'];
const INTENTION_SECTIONS = ['求职意向', '意向', '求职期望'];
const EDU_SECTIONS = ['教育经历', '教育背景', '学习经历', '教育信息', '学历信息', '教育情况', '求学经历'];
const WORK_SECTIONS = ['工作经历', '工作履历', '实习经历', '工作/实习经历', '实践经历', '工作经验', '实习/工作经历', '实习经验', '工作情况', '任职经历', '从业经历', '实习情况'];
const LANG_SECTIONS = ['英语', '语言', '外语'];
const SKILL_SECTIONS = ['专业技能', '技能', '技能特长', '专业技能与特长'];
const PROJECT_SECTIONS = ['项目经历', '项目经验', '科研经历', '项目/科研经历', '科研项目', '项目实践'];
const CAMPUS_SECTIONS = ['校园', '在校', '校内', '社团', '学生干部', '学生工作', '学生会'];
const PRACTICE_SECTIONS = ['社会实践', '志愿', '公益'];
const HONOR_SECTIONS = ['荣誉', '获奖', '奖励', '奖惩', '奖项'];
const CERT_SECTIONS = ['证书信息', '证书', '资格证书', '职业资格', '执业资格', '职(执)业资格'];
const SELF_SECTIONS = ['自我评价', '自我描述', '个人评价', '自我介绍'];

export const PATH_RULES: PathRule[] = [
  // ---------- 基本信息 ----------
  { key: 'basic.name', scope: 'single', synonyms: ['姓名', '真实姓名', 'Name', '中文姓名', '您的姓名', '本人姓名', '申请人姓名', '姓名(中文)'], exclude: ['紧急', '英文', '父', '母', '联系人', '推荐', '证明', '配偶', '导师', '拼音', '曾用'], sections: BASIC_SECTIONS, idHints: ['name', 'fullname', 'full_name', 'realname'], valueType: 'text', sensitivity: 'medium' },
  { key: 'basic.nameEn', scope: 'single', synonyms: ['英文名', '英文姓名', 'EnglishName'], sections: BASIC_SECTIONS, idHints: ['englishname', 'name_en'], valueType: 'text', sensitivity: 'medium' },
  { key: 'basic.gender', scope: 'single', synonyms: ['性别', 'Gender', 'Sex'], sections: BASIC_SECTIONS, idHints: ['gender', 'sex'], valueType: 'enum', dict: 'gender', sensitivity: 'medium' },
  { key: 'basic.birthDate', scope: 'single', synonyms: ['出生日期', '出生年月', '生日', '出生年月日', 'Birthday', 'DateofBirth', '出生日期(公历)', '出生时间'], sections: BASIC_SECTIONS, idHints: ['birthdate', 'birthday', 'birth'], valueType: 'date', sensitivity: 'medium' },
  // 证件类型只选类型（身份证/护照…），证件号码始终由本人填写
  { key: 'basic.idType', scope: 'single', synonyms: ['证件类型', '证件号码类型'], sections: BASIC_SECTIONS, idHints: ['identified_type', 'idtype', 'cardtype', 'id_card_type'], valueType: 'enum', dict: 'idType', sensitivity: 'high' },
  { key: 'basic.idNumber', scope: 'single', synonyms: ['证件号码', '证件号', '身份证号', '身份证号码', '身份证'], sections: BASIC_SECTIONS, idHints: ['identified_number', 'idnumber', 'idcard'], valueType: 'manual', manualNote: '证件号由本人填写', sensitivity: 'high' },
  { key: 'basic.nationality', scope: 'single', synonyms: ['国籍', 'Nationality', '国籍/地区', '国籍(地区)', '国家/地区'], sections: BASIC_SECTIONS, idHints: ['country', 'nationality'], valueType: 'enum', dict: 'nationality', sensitivity: 'low' },
  { key: 'basic.ethnicity', scope: 'single', synonyms: ['民族', '民族(族别)'], sections: BASIC_SECTIONS, idHints: ['nation', 'ethnicity', 'ethnic'], valueType: 'enum', dict: 'ethnicity', sensitivity: 'medium' },
  { key: 'basic.politicalStatus', scope: 'single', synonyms: ['政治面貌'], sections: BASIC_SECTIONS, idHints: ['political', 'politics'], valueType: 'enum', dict: 'politicalStatus', sensitivity: 'high' },
  { key: 'basic.partyJoinDate', scope: 'single', synonyms: ['入党时间', '入党日期'], sections: BASIC_SECTIONS, valueType: 'date', sensitivity: 'high' },
  { key: 'basic.maritalStatus', scope: 'single', synonyms: ['婚姻状况', '婚姻状态', '婚否'], sections: BASIC_SECTIONS, idHints: ['marriage', 'marital'], valueType: 'enum', dict: 'marital', sensitivity: 'high' },
  { key: 'basic.healthStatus', scope: 'single', synonyms: ['健康状况', '身体状况'], sections: BASIC_SECTIONS, idHints: ['health'], valueType: 'text', sensitivity: 'high' },
  { key: 'basic.heightCm', scope: 'single', synonyms: ['身高', '身高(cm)', '身高(厘米)', '身高(CM)', '身高cm'], sections: BASIC_SECTIONS, idHints: ['height'], valueType: 'number', sensitivity: 'medium' },
  { key: 'basic.nativePlace', scope: 'single', synonyms: ['籍贯', '籍贯(省市)', '籍贯所在地', '籍贯地'], keywords: ['籍贯'], sections: BASIC_SECTIONS, idHints: ['family_home', 'nativeplace', 'native_place', 'jiguan'], valueType: 'region', sensitivity: 'medium' },
  { key: 'basic.studentOrigin', scope: 'single', synonyms: ['生源地', '生源所在地', '高考生源地', '生源地区', '生源省份', '生源所在省', '生源地(高考前户籍所在地)'], keywords: ['生源'], sections: BASIC_SECTIONS, idHints: ['student_origin', 'origin'], valueType: 'region', sensitivity: 'medium' },
  { key: 'basic.hukou', scope: 'single', synonyms: ['户口所在地', '户籍所在地', '户籍地', '户口所在城市', '户籍'], keywords: ['户口', '户籍'], exclude: ['性质', '现'], sections: BASIC_SECTIONS, idHints: ['hukou', 'household', 'domicile'], valueType: 'region', sensitivity: 'high' },
  { key: 'basic.hukouType', scope: 'single', synonyms: ['户口性质', '户籍性质', '户口类型'], sections: BASIC_SECTIONS, valueType: 'enum', sensitivity: 'high' },
  { key: 'basic.currentResidence', scope: 'single', synonyms: ['现居住地', '现居地', '现住址', '现居住城市', '目前所在地', '现居住地址', '现所在地', '所在城市', '现居城市', '目前居住地', '目前居住城市', '当前所在城市', '当前所在地', '当前居住地', '当前城市', '现所在城市', '目前所在城市', '居住地', '居住城市', '常住地', '现居地址'], keywords: ['现居', '现住'], exclude: ['户口', '户籍'], sections: BASIC_SECTIONS, idHints: ['location', 'residence', 'current_city'], valueType: 'region', sensitivity: 'medium' },
  { key: 'basic.photo', scope: 'single', synonyms: ['上传照片', '照片', '证件照', '个人照片', '头像'], sections: BASIC_SECTIONS, idHints: ['avatar', 'photo'], valueType: 'manual', manualNote: '照片需本人选择文件上传', sensitivity: 'medium' },

  // ---------- 联系方式 ----------
  { key: 'contact.mobile', scope: 'single', synonyms: ['手机号', '手机号码', '手机', '联系电话', '移动电话', '本人手机号', '本人手机', '联系手机', '手机号码(中国大陆)', '联系手机号', '移动电话号码'], exclude: ['紧急', '父', '母'], sections: CONTACT_SECTIONS, idHints: ['telephone', 'mobile', 'phone'], valueType: 'text', sensitivity: 'high' },
  { key: 'contact.email', scope: 'single', synonyms: ['邮箱', '电子邮箱', '邮箱地址', '电子邮件', '联系邮箱', '电子信箱', '个人邮箱', 'Email', 'E-mail', '常用邮箱', '邮件地址', '联系邮件', '电子邮件地址', 'E-mail地址'], sections: CONTACT_SECTIONS, idHints: ['email', 'mail'], valueType: 'text', sensitivity: 'medium' },
  { key: 'contact.address', scope: 'single', synonyms: ['通讯地址', '详细地址', '联系地址', '家庭住址', '家庭地址', '通信地址', '邮寄地址'], sections: CONTACT_SECTIONS, idHints: ['address'], valueType: 'text', sensitivity: 'high' },
  { key: 'contact.postalCode', scope: 'single', synonyms: ['邮编', '邮政编码'], sections: CONTACT_SECTIONS, idHints: ['postcode', 'zipcode', 'postal'], valueType: 'text', sensitivity: 'medium' },
  { key: 'contact.emergencyContact.name', scope: 'single', synonyms: ['紧急联系人', '紧急联系人姓名'], sections: CONTACT_SECTIONS, idHints: ['contact_name', 'emergency_name'], valueType: 'text', sensitivity: 'high' },
  { key: 'contact.emergencyContact.relation', scope: 'single', synonyms: ['紧急联系人关系', '与紧急联系人关系', '与本人关系'], sections: CONTACT_SECTIONS, valueType: 'text', sensitivity: 'high' },
  { key: 'contact.emergencyContact.mobile', scope: 'single', synonyms: ['紧急联系人电话', '紧急联系人手机', '紧急联系电话', '紧急联系人手机号', '紧急联系人联系方式', '紧急联系人联系电话', '紧急联系人手机号码', '紧急联系人电话号码', '紧急联系方式'], sections: CONTACT_SECTIONS, idHints: ['contact_telephone', 'emergency_phone'], valueType: 'text', sensitivity: 'high' },

  // ---------- 求职意向 ----------
  { key: 'intention.salaryMin', scope: 'single', synonyms: ['最低薪资', '最低薪资(元/月)', '期望薪资下限', '最低期望薪资'], sections: INTENTION_SECTIONS, idHints: ['salary_min', 'minsalary'], valueType: 'number', sensitivity: 'low' },
  { key: 'intention.salaryMax', scope: 'single', synonyms: ['最高薪资', '最高薪资(元/月)', '期望薪资上限', '最高期望薪资'], sections: INTENTION_SECTIONS, idHints: ['salary_max', 'maxsalary'], valueType: 'number', sensitivity: 'low' },
  { key: 'intention.acceptJobAdjustment', scope: 'single', synonyms: ['是否接受岗位调剂', '是否服从岗位调剂', '服从岗位调剂', '接受岗位调剂', '是否服从调剂', '服从调剂', '是否接受调剂', '接受调剂', '是否接受职位调剂', '是否服从职位调剂', '职位调剂', '岗位调剂', '是否同意调剂'], sections: INTENTION_SECTIONS, valueType: 'enum', dict: 'triState', sensitivity: 'low' },
  { key: 'intention.acceptEmployerAdjustment', scope: 'single', synonyms: ['是否接受单位调剂', '是否服从单位调剂', '服从单位调剂', '接受单位调剂'], sections: INTENTION_SECTIONS, valueType: 'enum', dict: 'triState', sensitivity: 'low' },
  { key: 'intention.earliestStartDate', scope: 'single', synonyms: ['最早到岗时间', '最早可参加实习时间', '可到岗时间', '最早到岗日期', '到岗时间', '预计到岗时间', '可入职时间', '最快到岗时间', '最早入职时间', '预计入职时间', '可到岗日期', '到岗日期', '预计到岗日期', '最早可到岗时间'], sections: [...INTENTION_SECTIONS, ...BASIC_SECTIONS], valueType: 'date', sensitivity: 'low' },
  { key: 'intention.cities', scope: 'single', synonyms: ['期望工作城市', '意向城市', '期望城市', '意向工作城市', '期望工作地点', '意向工作地点', '期望工作地', '意向工作地', '期望地点', '工作地点意向', '期望工作地区', '意向地点'], sections: INTENTION_SECTIONS, valueType: 'regions', manualNote: '期望城市弹窗暂不支持，请手动选择', sensitivity: 'low' },

  { key: 'derived.salary', scope: 'single', synonyms: ['期望薪资', '期望月薪', '期望薪酬', '期望工资', '薪资要求', '期望薪资范围', '期望薪水', '期望待遇', '薪资期望', '月薪要求', '期望薪资(元/月)', '期望月薪(元)'], exclude: ['年薪', '当前', '目前', '下限', '上限', '最低', '最高'], sections: [...INTENTION_SECTIONS, ...BASIC_SECTIONS], idHints: ['expect_salary', 'expected_salary'], valueType: 'salary', sensitivity: 'low' },

  // ---------- 派生值 ----------
  { key: 'derived.highestDegree', scope: 'single', synonyms: ['最高学位'], sections: BASIC_SECTIONS, valueType: 'derived-highest-level', dict: 'degree', sensitivity: 'low' },
  { key: 'derived.englishCert', scope: 'single', synonyms: ['英语水平', '英语等级', '外语水平', '外语等级', '英语能力', '英语证书', '英语四六级', '英语等级证书', '外语等级证书'], sections: BASIC_SECTIONS, valueType: 'derived-highest-level', dict: 'languageCert', sensitivity: 'low' },
  { key: 'derived.cet4Score', scope: 'single', synonyms: ['英语四级成绩', 'CET-4成绩', 'CET4成绩', '四级成绩', '四级分数', '英语四级分数', '大学英语四级成绩', 'CET4分数'], sections: BASIC_SECTIONS, valueType: 'text', sensitivity: 'low' },
  { key: 'derived.cet6Score', scope: 'single', synonyms: ['英语六级成绩', 'CET-6成绩', 'CET6成绩', '六级成绩', '六级分数', '英语六级分数', '大学英语六级成绩', 'CET6分数'], sections: BASIC_SECTIONS, valueType: 'text', sensitivity: 'low' },
  { key: 'derived.highestLevel', scope: 'single', synonyms: ['最高学历', '全日制最高学历', '最高学历(全日制)'], sections: BASIC_SECTIONS, valueType: 'derived-highest-level', dict: 'educationLevel', sensitivity: 'low' },
  { key: 'derived.highestSchoolRegion', scope: 'single', synonyms: ['最高学历毕业院校所属地区', '毕业院校所在地', '毕业院校所在地区'], sections: BASIC_SECTIONS, valueType: 'derived-highest-region', sensitivity: 'low' },

  // ---------- 教育经历 ----------
  { key: 'education.level', scope: 'education', synonyms: ['学历', '学历层次', '学历类别', '学历水平', '所获学历'], keywords: ['学历'], exclude: ['最高', '是否涉及'], sections: EDU_SECTIONS, idHints: ['education', 'edu_level', 'degree_level'], valueType: 'enum', dict: 'educationLevel', sensitivity: 'low', dependency: true },
  { key: 'education.degree', scope: 'education', synonyms: ['学位', '所获学位', '取得学位', '学位类型', '获得学位', '学位名称'], keywords: ['学位'], exclude: ['双学位'], sections: EDU_SECTIONS, idHints: ['degree'], valueType: 'enum', dict: 'degree', sensitivity: 'low' },
  { key: 'education.hasLevel', scope: 'education', synonyms: ['是否涉及该段学历'], sections: EDU_SECTIONS, idHints: ['skip_edu'], valueType: 'has-level', sensitivity: 'low', dependency: true },
  { key: 'education.school', scope: 'education', synonyms: ['学校名称', '学校', '毕业院校', '院校名称', '就读院校', '院校', 'School', '毕业学校', '就读学校', '学校全称', '毕业院校名称', '院校全称', '毕业学校名称', '所在学校', '就读院校名称', '学校(全称)', '大学名称'], exclude: ['本科院校', '高中', '所属地区', '所在地'], sections: EDU_SECTIONS, idHints: ['school', 'school_cn', 'college_name'], valueType: 'school', sensitivity: 'low' },
  { key: 'education.college', scope: 'education', synonyms: ['院系', '学院', '所在院系', '所在学院', '学院名称', '所属院系', '院系名称', '所属学院', '所在学院(系)', '学院/系', '院(系)'], sections: EDU_SECTIONS, idHints: ['department', 'faculty'], valueType: 'text', sensitivity: 'low' },
  { key: 'education.majorCategory', scope: 'education', synonyms: ['专业分类', '专业类别', '学科门类', '专业类'], sections: EDU_SECTIONS, idHints: ['major_category'], valueType: 'major-category', sensitivity: 'low' },
  { key: 'education.major', scope: 'education', synonyms: ['专业名称', '专业', '所学专业', '就读专业', '主修专业', '专业全称', '专业(全称)', '所读专业', '所学专业名称', '毕业专业'], exclude: ['分类', '类别', '排名', '门类'], sections: EDU_SECTIONS, idHints: ['major', 'major_cn'], valueType: 'text', sensitivity: 'low' },
  { key: 'education.researchDirection', scope: 'education', synonyms: ['研究方向', '专业方向', '研究领域'], sections: EDU_SECTIONS, idHints: ['research'], valueType: 'text', sensitivity: 'low' },
  { key: 'education.period', scope: 'education', synonyms: ['就读年月', '就读时间', '在校时间', '起止时间', '学习时间', '起止日期', '在读时间', '在校起止时间', '就读起止时间', '起止年月', '教育时间', '就读日期'], sections: EDU_SECTIONS, idHints: ['period'], valueType: 'period', sensitivity: 'low' },
  { key: 'education.start', scope: 'education', synonyms: ['入学时间', '入学日期', '入学年月', '开始时间', '开始日期', '起始时间', '起始日期', '开始年月', '入校时间', '就读开始时间'], keywords: ['入学'], sections: EDU_SECTIONS, idHints: ['start', 'begin'], valueType: 'date', sensitivity: 'low' },
  { key: 'education.end', scope: 'education', synonyms: ['毕业时间', '毕业日期', '毕业年月', '结束时间', '结束日期', '截止时间', '结束年月', '预计毕业时间', '毕业(预计)时间', '预计毕业日期', '预计毕业年月', '毕业时间(预计)', '就读结束时间', '终止时间'], keywords: ['毕业时间', '毕业日期', '毕业年月'], sections: EDU_SECTIONS, idHints: ['end', 'graduate'], valueType: 'date-or-present', sensitivity: 'low' },
  { key: 'education.studyMode', scope: 'education', synonyms: ['全日制', '学习形式', '学习方式', '是否全日制', '是否为全日制', '教育形式', '就读方式', '教育类型', '学历性质', '培养形式', '就读形式'], sections: EDU_SECTIONS, idHints: ['is_fulltime', 'fulltime'], valueType: 'enum', dict: 'studyMode', sensitivity: 'low' },
  { key: 'education.admissionType', scope: 'education', synonyms: ['统招', '是否统招', '招生类型', '招生方式', '是否为统招', '是否统招统分'], sections: EDU_SECTIONS, valueType: 'enum', dict: 'admission', sensitivity: 'low' },
  { key: 'education.durationYears', scope: 'education', synonyms: ['学制'], sections: EDU_SECTIONS, idHints: ['school_system'], valueType: 'years', sensitivity: 'low' },
  { key: 'education.isTransferFromJuniorCollege', scope: 'education', synonyms: ['是否专升本'], sections: EDU_SECTIONS, valueType: 'enum', dict: 'triState', sensitivity: 'low' },
  { key: 'education.hasDoubleDegree', scope: 'education', synonyms: ['是否有双学位', '是否双学位'], sections: EDU_SECTIONS, valueType: 'enum', dict: 'triState', sensitivity: 'low' },
  { key: 'education.gpa', scope: 'education', synonyms: ['成绩(GPA)', 'GPA', '绩点', '平均学分绩点', '平均绩点', '学分绩点', 'GPA成绩', 'GPA绩点', '绩点(GPA)'], sections: EDU_SECTIONS, idHints: ['gpa', 'gpa_score'], valueType: 'text', sensitivity: 'low' },
  { key: 'education.rank', scope: 'education', synonyms: ['专业排名', '成绩排名', '排名', '专业成绩排名', '专业排名(前%)', '学习成绩排名', '成绩排名(专业)'], sections: EDU_SECTIONS, idHints: ['rank'], valueType: 'text', sensitivity: 'low' },
  { key: 'education.isOverseas', scope: 'education', synonyms: ['是否有海外学习经历', '是否海外学习经历', '是否有海外留学经历', '海外学习经历'], sections: EDU_SECTIONS, idHints: ['is_oversea'], valueType: 'enum', dict: 'triState', sensitivity: 'low' },
  { key: 'education.overseasYears', scope: 'education', synonyms: ['海外学习经历年限', '海外学习年限', '留学年限'], sections: EDU_SECTIONS, idHints: ['oversea_experience'], valueType: 'years', sensitivity: 'low' },
  { key: 'education.isStudentCadre', scope: 'education', synonyms: ['是否是学生干部', '是否学生干部', '是否担任学生干部'], sections: EDU_SECTIONS, valueType: 'enum', dict: 'triState', sensitivity: 'low' },
  { key: 'education.trainingMode', scope: 'education', synonyms: ['培养方式'], sections: EDU_SECTIONS, valueType: 'text', sensitivity: 'low' },
  { key: 'education.schoolExperience', scope: 'education', synonyms: ['在校经历', '在校情况'], sections: EDU_SECTIONS, idHints: ['experience'], valueType: 'longtext', sensitivity: 'low' },

  { key: 'education.mainCourses', scope: 'education', synonyms: ['主修课程', '主要课程', '专业课程', '核心课程', '所学课程', '主干课程', '在校课程', '相关课程'], sections: EDU_SECTIONS, idHints: ['courses', 'main_courses'], valueType: 'text', sensitivity: 'low' },

  // ---------- 工作/实习 ----------
  { key: 'work.company', scope: 'work', synonyms: ['单位名称', '公司名称', '工作单位', '实习单位', '企业名称', '实习公司', '实习单位名称', '公司', '企业/单位名称', '就职单位', '单位', '所在单位', '公司全称', '任职公司', '单位全称', '实习公司名称', '工作单位名称', '就职公司', '实习企业', '所在公司', '公司/单位名称'], exclude: ['性质'], sections: WORK_SECTIONS, idHints: ['company_name', 'company'], valueType: 'text', sensitivity: 'low' },
  { key: 'work.companyNature', scope: 'work', synonyms: ['单位性质', '公司性质', '企业性质'], sections: WORK_SECTIONS, idHints: ['company_nature'], valueType: 'enum', sensitivity: 'low' },
  { key: 'work.department', scope: 'work', synonyms: ['部门', '所在部门', '实习部门', '部门名称', '工作部门', '任职部门', '所属部门'], sections: WORK_SECTIONS, idHints: ['department'], valueType: 'text', sensitivity: 'low' },
  { key: 'work.title', scope: 'work', synonyms: ['职位名称', '职位', '岗位', '岗位名称', '职务', '实习岗位', '实习职位', '担任职务', '所任职位', '工作岗位', '担任职位', '职务名称', '岗位/职位', '所在岗位', '工作职位', '实习岗位名称', '实习职务', '职位/岗位', '任职岗位', '职称/职位'], sections: WORK_SECTIONS, idHints: ['job_name', 'position', 'title'], valueType: 'text', sensitivity: 'low' },
  { key: 'work.kind', scope: 'work', synonyms: ['工作性质', '工作类型', '经历类型'], sections: WORK_SECTIONS, idHints: ['employee_type'], valueType: 'enum', dict: 'workKind', sensitivity: 'low' },
  { key: 'work.period', scope: 'work', synonyms: ['在职时间', '工作时间', '起止时间', '实习时间', '实习起止时间', '任职时间', '起止日期', '起止年月', '在职起止时间', '工作起止时间', '工作日期', '实习日期', '实习周期', '在岗时间'], sections: WORK_SECTIONS, valueType: 'period', sensitivity: 'low' },
  { key: 'work.start', scope: 'work', synonyms: ['开始时间', '入职时间', '起始时间', '开始日期', '实习开始时间', '起始日期', '开始年月', '入职日期', '工作开始时间', '任职开始时间', '实习开始日期'], keywords: ['入职'], sections: WORK_SECTIONS, idHints: ['period_start', 'start'], valueType: 'date', sensitivity: 'low' },
  { key: 'work.end', scope: 'work', synonyms: ['结束时间', '离职时间', '截止时间', '结束日期', '实习结束时间', '截止日期', '结束年月', '离职日期', '工作结束时间', '任职结束时间', '实习结束日期', '终止时间'], keywords: ['离职'], sections: WORK_SECTIONS, idHints: ['period_end', 'end'], valueType: 'date-or-present', sensitivity: 'low' },
  { key: 'work.description', scope: 'work', synonyms: ['工作内容', '工作描述', '职责描述', '工作职责', '实习内容', '实习描述', '主要职责', '工作职责描述', '职位描述', '经历描述', '工作内容描述', '主要工作内容', '主要工作', '岗位职责', '实习职责', '工作内容及职责', '描述', '职责', '主要工作职责', '工作内容/职责', '实习工作内容', '工作详情', '实践内容'], sections: WORK_SECTIONS, idHints: ['introduction', 'description'], valueType: 'longtext', sensitivity: 'low' },
  { key: 'work.location', scope: 'work', synonyms: ['工作地区', '工作地点', '工作城市', '实习地点', '实习城市', '所在城市', '工作所在地'], sections: WORK_SECTIONS, idHints: ['location'], valueType: 'region', sensitivity: 'low' },
  { key: 'work.salary', scope: 'work', synonyms: ['职位月薪(税前)', '职位月薪', '月薪(税前)', '税前月薪', '实习月薪'], sections: WORK_SECTIONS, idHints: ['salary'], valueType: 'number', sensitivity: 'medium' },
  { key: 'work.hasReferee', scope: 'work', synonyms: ['是否有证明人', '有无证明人', '是否有工作证明人'], sections: WORK_SECTIONS, idHints: ['is_references'], valueType: 'enum', dict: 'triState', sensitivity: 'low' },
  { key: 'work.note', scope: 'work', synonyms: ['补充说明', '备注'], sections: WORK_SECTIONS, idHints: ['other_description'], valueType: 'text', sensitivity: 'low' },

  // ---------- 学生干部 / 社团、社会实践 ----------
  { key: 'studentLeadership.organization', scope: 'studentLeadership', synonyms: ['组织名称', '组织', '社团名称', '社团', '所在组织', '学生组织', '社团/组织名称', '组织/社团名称', '所在社团', '部门/组织', '经历名称'], sections: CAMPUS_SECTIONS, idHints: ['organization'], valueType: 'text', sensitivity: 'low' },
  { key: 'studentLeadership.role', scope: 'studentLeadership', synonyms: ['职务', '担任职务', '职务名称', '担任角色', '角色', '职位', '职位名称', '担任职位', '岗位', '所任职务', '校内职务', '学生干部职务', '在校职务'], sections: CAMPUS_SECTIONS, idHints: ['position', 'role'], valueType: 'text', sensitivity: 'low' },
  { key: 'studentLeadership.period', scope: 'studentLeadership', synonyms: ['起止时间', '起止日期', '起止年月', '任职时间', '活动时间', '实践时间', '在职时间'], sections: CAMPUS_SECTIONS, valueType: 'period', sensitivity: 'low' },
  { key: 'studentLeadership.start', scope: 'studentLeadership', synonyms: ['开始时间', '开始日期', '起始时间', '起始日期', '开始年月', '任职开始时间'], sections: CAMPUS_SECTIONS, valueType: 'date', sensitivity: 'low' },
  { key: 'studentLeadership.end', scope: 'studentLeadership', synonyms: ['结束时间', '结束日期', '截止时间', '结束年月', '任职结束时间'], sections: CAMPUS_SECTIONS, valueType: 'date-or-present', sensitivity: 'low' },
  { key: 'studentLeadership.description', scope: 'studentLeadership', synonyms: ['描述', '经历描述', '工作内容', '职责描述', '主要职责', '工作描述', '工作职责', '职务描述', '活动描述', '职务说明', '工作业绩', '职责', '校园经历描述'], sections: CAMPUS_SECTIONS, idHints: ['description'], valueType: 'longtext', sensitivity: 'low' },
  { key: 'socialPractice.organization', scope: 'socialPractice', synonyms: ['实践名称', '实践单位', '组织名称', '单位名称', '实践单位名称', '活动名称', '实践组织', '实践项目', '实践机构', '社会实践名称', '组织/单位'], sections: PRACTICE_SECTIONS, idHints: ['organization'], valueType: 'text', sensitivity: 'low' },
  { key: 'socialPractice.role', scope: 'socialPractice', synonyms: ['职务', '担任职务', '职务名称', '担任角色', '角色', '职位', '职位名称', '担任职位', '岗位', '所任职务', '实践角色', '实践岗位'], sections: PRACTICE_SECTIONS, idHints: ['position', 'role'], valueType: 'text', sensitivity: 'low' },
  { key: 'socialPractice.period', scope: 'socialPractice', synonyms: ['起止时间', '起止日期', '起止年月', '任职时间', '活动时间', '实践时间', '在职时间'], sections: PRACTICE_SECTIONS, valueType: 'period', sensitivity: 'low' },
  { key: 'socialPractice.start', scope: 'socialPractice', synonyms: ['开始时间', '开始日期', '起始时间', '起始日期', '开始年月', '任职开始时间'], sections: PRACTICE_SECTIONS, valueType: 'date', sensitivity: 'low' },
  { key: 'socialPractice.end', scope: 'socialPractice', synonyms: ['结束时间', '结束日期', '截止时间', '结束年月', '任职结束时间'], sections: PRACTICE_SECTIONS, valueType: 'date-or-present', sensitivity: 'low' },
  { key: 'socialPractice.description', scope: 'socialPractice', synonyms: ['描述', '经历描述', '工作内容', '职责描述', '主要职责', '工作描述', '工作职责', '实践内容', '实践描述', '活动描述', '实践经历描述', '活动内容', '社会实践描述'], sections: PRACTICE_SECTIONS, idHints: ['description'], valueType: 'longtext', sensitivity: 'low' },

  // ---------- 语言 ----------
  { key: 'languages.certificate', scope: 'languages', synonyms: ['证书名称', '语言证书', '外语证书', '英语证书', '等级考试', '证书/等级', '语言等级', '证书等级', '外语等级', '考试名称', '考试类型', '语言考试', '外语考试', '语言证书名称', '英语等级', '等级证书'], sections: LANG_SECTIONS, valueType: 'enum', dict: 'languageCert', sensitivity: 'low' },
  { key: 'languages.score', scope: 'languages', synonyms: ['成绩', '分数', '考试成绩', '考试分数', '证书成绩', '等级成绩', '得分'], sections: LANG_SECTIONS, valueType: 'text', sensitivity: 'low' },
  { key: 'languages.language', scope: 'languages', synonyms: ['语种', '语言', '外语语种', '语言类型', '语言名称', '语言种类', '外语种类'], sections: LANG_SECTIONS, valueType: 'text', sensitivity: 'low' },
  { key: 'languages.listenSpeak', scope: 'languages', synonyms: ['听说能力', '听说水平', '听说', '听说程度', '口语水平'], sections: LANG_SECTIONS, idHints: ['listen_say'], valueType: 'enum', dict: 'skillLevel', sensitivity: 'low' },
  { key: 'languages.readWrite', scope: 'languages', synonyms: ['读写能力', '读写水平', '读写', '读写程度'], sections: LANG_SECTIONS, idHints: ['read_write'], valueType: 'enum', dict: 'skillLevel', sensitivity: 'low' },
  { key: 'languages.date', scope: 'languages', synonyms: ['获得时间', '考试时间', '获证时间', '获得日期', '考试日期', '获取时间', '取得时间', '发证时间'], sections: LANG_SECTIONS, valueType: 'date', sensitivity: 'low' },

  // ---------- 专业技能 ----------
  { key: 'skills.name', scope: 'skills', synonyms: ['技能类型', '技能名称', '技能', '技能名', '专业技能'], sections: SKILL_SECTIONS, idHints: ['skill_type', 'skill_name'], valueType: 'skill', sensitivity: 'low' },
  { key: 'skills.level', scope: 'skills', synonyms: ['技能掌握程度', '掌握程度', '熟练程度', '熟练度', '掌握水平', '技能水平', '技能等级', '使用程度'], sections: SKILL_SECTIONS, idHints: ['skill_level'], valueType: 'enum', dict: 'skillLevel', sensitivity: 'low' },

  // ---------- 项目、荣誉（国聘为 P1，通用扫描仍可识别） ----------
  { key: 'projects.name', scope: 'projects', synonyms: ['项目名称', '项目名', '科研项目名称', '课题名称', '项目/课题名称'], sections: PROJECT_SECTIONS, valueType: 'text', sensitivity: 'low' },
  { key: 'projects.role', scope: 'projects', synonyms: ['项目角色', '担任角色', '项目职务', '职务', '角色', '项目中角色', '担任职务', '担任职位', '本人角色', '参与角色', '所任角色', '项目中担任角色', '项目中的角色'], sections: PROJECT_SECTIONS, valueType: 'text', sensitivity: 'low' },
  { key: 'projects.organization', scope: 'projects', synonyms: ['所在单位', '项目单位', '所属公司', '所属单位', '项目所在单位', '项目所属公司'], sections: PROJECT_SECTIONS, valueType: 'text', sensitivity: 'low' },
  { key: 'projects.start', scope: 'projects', synonyms: ['开始时间', '项目开始时间', '开始日期', '起始时间', '起始日期', '开始年月', '项目开始日期'], sections: PROJECT_SECTIONS, valueType: 'date', sensitivity: 'low' },
  { key: 'projects.end', scope: 'projects', synonyms: ['结束时间', '项目结束时间', '结束日期', '截止时间', '结束年月', '项目结束日期', '终止时间'], sections: PROJECT_SECTIONS, valueType: 'date-or-present', sensitivity: 'low' },
  { key: 'projects.period', scope: 'projects', synonyms: ['起止时间', '项目时间', '起止日期', '项目起止时间', '起止年月', '项目周期', '项目起止日期', '参与时间'], sections: PROJECT_SECTIONS, valueType: 'period', sensitivity: 'low' },
  { key: 'projects.introduction', scope: 'projects', synonyms: ['项目介绍', '项目描述', '项目简介', '项目内容', '描述', '项目概述', '项目背景', '项目说明', '经历描述', '项目详情', '项目内容描述'], sections: PROJECT_SECTIONS, valueType: 'longtext', sensitivity: 'low' },
  { key: 'projects.duty', scope: 'projects', synonyms: ['项目职责', '本人职责', '个人职责', '项目中职责', '职责描述', '主要职责', '职责', '工作内容', '个人工作内容', '负责内容', '承担工作', '个人贡献', '本人工作'], sections: PROJECT_SECTIONS, valueType: 'longtext', sensitivity: 'low' },
  { key: 'projects.achievement', scope: 'projects', synonyms: ['项目成果', '项目业绩', '项目成就', '项目成绩', '项目结果', '成果'], sections: PROJECT_SECTIONS, valueType: 'longtext', sensitivity: 'low' },
  { key: 'honors.name', scope: 'honors', synonyms: ['奖励名称', '荣誉名称', '奖项名称', '奖项', '获奖名称', '奖励/荣誉名称', '荣誉/奖项名称', '荣誉称号', '奖励项目', '奖项/荣誉名称', '获奖项目', '所获奖项', '荣誉奖项', '获奖奖项', '奖励'], sections: HONOR_SECTIONS, valueType: 'text', sensitivity: 'low' },
  { key: 'honors.date', scope: 'honors', synonyms: ['获得时间', '获奖时间', '获奖日期', '颁发日期', '获得日期', '颁发时间', '颁奖时间', '奖励时间', '获得年月', '获奖年月', '授予时间'], sections: HONOR_SECTIONS, idHints: ['issued_on'], valueType: 'date', sensitivity: 'low' },
  { key: 'honors.level', scope: 'honors', synonyms: ['奖励级别', '获奖级别', '奖项级别', '荣誉级别', '奖励层次', '获奖层次', '级别'], sections: HONOR_SECTIONS, valueType: 'enum', dict: 'honorLevel', sensitivity: 'low' },
  { key: 'honors.grade', scope: 'honors', synonyms: ['获奖等级', '奖励等级', '奖项等级', '荣誉等级', '等级', '奖次'], sections: HONOR_SECTIONS, valueType: 'enum', dict: 'honorGrade', sensitivity: 'low' },
  { key: 'honors.issuer', scope: 'honors', synonyms: ['颁发机构', '颁奖单位', '颁奖机构', '颁发单位', '授予单位', '授奖单位', '发奖单位', '奖励单位', '颁发部门', '授予机构'], sections: HONOR_SECTIONS, idHints: ['authority'], valueType: 'text', sensitivity: 'low' },
  { key: 'honors.description', scope: 'honors', synonyms: ['描述', '奖励描述', '获奖描述', '荣誉描述', '奖项描述', '奖励说明', '获奖说明', '奖项说明', '奖励内容'], sections: HONOR_SECTIONS, idHints: ['description'], valueType: 'longtext', sensitivity: 'low' },
  { key: 'certificates.name', scope: 'certificates', synonyms: ['证书名称', '证书', '资格证书名称', '证书名', '资格名称', '职业资格名称', '执业资格名称', '所获证书'], sections: CERT_SECTIONS, valueType: 'certificate', sensitivity: 'low' },
  { key: 'certificates.date', scope: 'certificates', synonyms: ['获得时间', '获得日期', '发证日期', '发证时间', '获证时间', '取得时间', '取得日期', '颁发日期', '颁发时间', '获取时间', '证书获得时间'], sections: CERT_SECTIONS, valueType: 'date', sensitivity: 'low' },

  // ---------- 文字模板（只原样插入本人写好的文字，不生成） ----------
  { key: 'textTemplates.selfAssessment', scope: 'single', synonyms: ['自我评价', '自我描述', '个人评价', '自我介绍', '个人简介', '个人优势', '自我总结', '个人总结', '自我陈述', '个人描述'], sections: SELF_SECTIONS, idHints: ['assessment', 'self_evaluation', 'selfassessment'], valueType: 'longtext', sensitivity: 'low' },
];

export const RULES_BY_KEY: Record<string, PathRule> = Object.fromEntries(PATH_RULES.map((r) => [r.key, r]));

/** 通用区块识别：区块标题 → 集合。 */
/** 区块标题 → 作用域。需本人完成的区块（家庭成员等）按单项处理，由适配器的 manual 模式拦住。 */
export function guessCollection(sectionTitle: string | undefined): PathRule['scope'] {
  const g = guessSection(sectionTitle).collection;
  return g === 'manual' ? 'single' : g;
}
