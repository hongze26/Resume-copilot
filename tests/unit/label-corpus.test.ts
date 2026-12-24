// 字段叫法语料：各招聘网站常见的“区块 + 字段名”写法 → 应该对应档案的哪一项。
// null 表示不能对应到任何一项（填错比不填更费时间）。新遇到的叫法加在这里，再去 semantic.ts 补同义词。
import { describe, expect, it } from 'vitest';
import { guessSection } from '../../src/core/matcher/sections';
import { bestMatch, levelFromScore } from '../../src/core/matcher/score';
import type { ControlKind } from '../../src/core/plan/types';
import { buildPlan, salaryRange, type PlanContext } from '../../src/core/plan/plan';
import { fd, sampleProfile } from './helpers';

type Row = [section: string, label: string, kind: ControlKind, key: string | null];

export const CORPUS: Row[] = [
  // 基本信息
  ['基本信息', '姓名', 'text', 'basic.name'],
  ['基本信息', '您的姓名', 'text', 'basic.name'],
  ['基本信息', '姓名拼音', 'text', null],
  ['基本信息', '性别', 'select', 'basic.gender'],
  ['基本信息', '出生日期', 'date', 'basic.birthDate'],
  ['基本信息', '出生年月日', 'date', 'basic.birthDate'],
  ['基本信息', '国籍/地区', 'select', 'basic.nationality'],
  ['基本信息', '身高(CM)', 'text', 'basic.heightCm'],
  ['基本信息', '婚育状况', 'select', null],
  ['基本信息', '籍贯', 'cascader', 'basic.nativePlace'],
  ['基本信息', '籍贯(省市)', 'cascader', 'basic.nativePlace'],
  ['基本信息', '生源地', 'cascader', 'basic.studentOrigin'],
  ['基本信息', '高考生源地', 'cascader', 'basic.studentOrigin'],
  ['基本信息', '生源地区', 'cascader', 'basic.studentOrigin'],
  ['基本信息', '现居城市', 'cascader', 'basic.currentResidence'],
  ['基本信息', '目前居住地', 'cascader', 'basic.currentResidence'],
  ['基本信息', '当前所在城市', 'cascader', 'basic.currentResidence'],
  ['基本信息', '当前所在地', 'cascader', 'basic.currentResidence'],
  ['基本信息', '居住地', 'cascader', 'basic.currentResidence'],
  ['基本信息', '居住城市', 'cascader', 'basic.currentResidence'],
  ['基本信息', '最高学历', 'select', 'derived.highestLevel'],
  ['基本信息', '最高学位', 'select', 'derived.highestDegree'],
  ['基本信息', '英语水平', 'select', 'derived.englishCert'],
  ['基本信息', '英语等级', 'select', 'derived.englishCert'],
  ['基本信息', '外语水平', 'select', 'derived.englishCert'],
  ['基本信息', '英语四级成绩', 'text', 'derived.cet4Score'],
  ['基本信息', 'CET-4成绩', 'text', 'derived.cet4Score'],
  ['基本信息', '英语六级成绩', 'text', 'derived.cet6Score'],
  ['基本信息', '六级分数', 'text', 'derived.cet6Score'],
  ['基本信息', '父亲姓名', 'text', null],
  ['基本信息', '推荐人姓名', 'text', null],
  ['基本信息', '微信号', 'text', null],
  // 联系方式
  ['联系方式', '手机号码', 'text', 'contact.mobile'],
  ['联系方式', '本人手机号', 'text', 'contact.mobile'],
  ['联系方式', '手机号码(中国大陆)', 'text', 'contact.mobile'],
  ['联系方式', '联系手机', 'text', 'contact.mobile'],
  ['联系方式', '电子邮箱', 'text', 'contact.email'],
  ['联系方式', '常用邮箱', 'text', 'contact.email'],
  ['联系方式', '邮件地址', 'text', 'contact.email'],
  ['联系方式', '通信地址', 'text', 'contact.address'],
  ['联系方式', '现居住详细地址', 'text', null],
  ['联系方式', '邮政编码', 'text', 'contact.postalCode'],
  ['联系方式', '紧急联系人姓名', 'text', 'contact.emergencyContact.name'],
  ['联系方式', '紧急联系人联系方式', 'text', 'contact.emergencyContact.mobile'],
  ['联系方式', '紧急联系人联系电话', 'text', 'contact.emergencyContact.mobile'],
  // 求职意向
  ['求职意向', '期望薪资', 'text', 'derived.salary'],
  ['求职意向', '期望月薪', 'text', 'derived.salary'],
  ['求职意向', '期望薪酬', 'text', 'derived.salary'],
  ['求职意向', '期望月薪(税前)', 'text', 'derived.salary'],
  ['求职意向', '期望年薪', 'text', null],
  ['求职意向', '当前薪资', 'text', null],
  ['求职意向', '期望城市', 'text', 'intention.cities'],
  ['求职意向', '期望工作地点', 'text', 'intention.cities'],
  ['求职意向', '意向工作地点', 'select', 'intention.cities'],
  ['求职意向', '期望工作地', 'select', 'intention.cities'],
  ['求职意向', '是否服从调剂', 'radio', 'intention.acceptJobAdjustment'],
  ['求职意向', '服从调剂', 'radio', 'intention.acceptJobAdjustment'],
  ['求职意向', '是否接受调剂', 'radio', 'intention.acceptJobAdjustment'],
  ['求职意向', '是否接受职位调剂', 'radio', 'intention.acceptJobAdjustment'],
  ['求职意向', '预计到岗时间', 'date', 'intention.earliestStartDate'],
  ['求职意向', '可入职时间', 'date', 'intention.earliestStartDate'],
  ['求职意向', '最快到岗时间', 'date', 'intention.earliestStartDate'],
  // 教育
  ['教育经历', '学历', 'select', 'education.level'],
  ['教育经历', '学位', 'select', 'education.degree'],
  ['教育经历', '所获学位', 'select', 'education.degree'],
  ['教育经历', '取得学位', 'select', 'education.degree'],
  ['教育经历', '毕业学校', 'text', 'education.school'],
  ['教育经历', '就读学校', 'text', 'education.school'],
  ['教育经历', '学校全称', 'text', 'education.school'],
  ['教育经历', '毕业院校名称', 'text', 'education.school'],
  ['教育经历', '学院名称', 'text', 'education.college'],
  ['教育经历', '所属院系', 'text', 'education.college'],
  ['教育经历', '院系名称', 'text', 'education.college'],
  ['教育经历', '就读专业', 'text', 'education.major'],
  ['教育经历', '主修专业', 'text', 'education.major'],
  ['教育经历', '专业全称', 'text', 'education.major'],
  ['教育经历', '第二专业', 'text', null],
  ['教育经历', '开始日期', 'date', 'education.start'],
  ['教育经历', '起始时间', 'date', 'education.start'],
  ['教育经历', '结束日期', 'date', 'education.end'],
  ['教育经历', '毕业时间(预计)', 'date', 'education.end'],
  ['教育经历', '预计毕业时间', 'date', 'education.end'],
  ['教育经历', '起止日期', 'date-range', 'education.period'],
  ['教育经历', '在读时间', 'date-range', 'education.period'],
  ['教育经历', '在校起止时间', 'date-range', 'education.period'],
  ['教育经历', '是否全日制', 'radio', 'education.studyMode'],
  ['教育经历', '是否为全日制', 'radio', 'education.studyMode'],
  ['教育经历', '教育形式', 'select', 'education.studyMode'],
  ['教育经历', '就读方式', 'select', 'education.studyMode'],
  ['教育经历', '是否统招', 'radio', 'education.admissionType'],
  ['教育经历', '成绩排名', 'select', 'education.rank'],
  ['教育经历', '班级排名', 'select', null],
  ['教育经历', '年级排名', 'select', null], // 档案里存的是专业排名，不能当年级排名填
  ['教育经历', '专业成绩排名', 'select', 'education.rank'],
  ['教育经历', '学分绩点', 'text', 'education.gpa'],
  ['教育经历', 'GPA成绩', 'text', 'education.gpa'],
  ['教育经历', '主修课程', 'textarea', 'education.mainCourses'],
  ['教育经历', '主要课程', 'textarea', 'education.mainCourses'],
  ['教育经历', '专业课程', 'textarea', 'education.mainCourses'],
  ['教育经历', '研究课题', 'text', null],
  ['教育经历', '导师姓名', 'text', null],
  // 工作、实习
  ['实习经历', '实习公司', 'text', 'work.company'],
  ['实习经历', '实习单位名称', 'text', 'work.company'],
  ['工作经历', '公司', 'text', 'work.company'],
  ['工作经历', '企业/单位名称', 'text', 'work.company'],
  ['工作经历', '就职单位', 'text', 'work.company'],
  ['实习经历', '实习岗位', 'text', 'work.title'],
  ['实习经历', '实习职位', 'text', 'work.title'],
  ['工作经历', '担任职务', 'text', 'work.title'],
  ['工作经历', '所任职位', 'text', 'work.title'],
  ['工作经历', '工作岗位', 'text', 'work.title'],
  ['实习经历', '实习部门', 'text', 'work.department'],
  ['工作经历', '部门名称', 'text', 'work.department'],
  ['实习经历', '实习内容', 'textarea', 'work.description'],
  ['实习经历', '实习描述', 'textarea', 'work.description'],
  ['工作经历', '主要职责', 'textarea', 'work.description'],
  ['工作经历', '工作职责描述', 'textarea', 'work.description'],
  ['工作经历', '职位描述', 'textarea', 'work.description'],
  ['实习经历', '经历描述', 'textarea', 'work.description'],
  ['实习经历', '实习起止时间', 'date-range', 'work.period'],
  ['工作经历', '任职时间', 'date-range', 'work.period'],
  ['工作经历', '开始日期', 'date', 'work.start'],
  ['工作经历', '结束日期', 'date', 'work.end'],
  ['实习经历', '实习开始时间', 'date', 'work.start'],
  ['实习经历', '实习结束时间', 'date', 'work.end'],
  ['工作经历', '离职原因', 'text', null],
  ['工作经历', '证明人电话', 'text', null],
  // 项目
  ['项目经历', '项目名', 'text', 'projects.name'],
  ['项目经历', '职务', 'text', 'projects.role'],
  ['项目经历', '角色', 'text', 'projects.role'],
  ['项目经验', '项目中角色', 'text', 'projects.role'],
  ['项目经验', '担任职务', 'text', 'projects.role'],
  ['项目经历', '起止日期', 'date-range', 'projects.period'],
  ['项目经历', '项目起止时间', 'date-range', 'projects.period'],
  ['项目经历', '开始日期', 'date', 'projects.start'],
  ['项目经历', '结束日期', 'date', 'projects.end'],
  ['项目经历', '项目简介', 'textarea', 'projects.introduction'],
  ['项目经历', '项目内容', 'textarea', 'projects.introduction'],
  ['项目经历', '描述', 'textarea', 'projects.introduction'],
  ['项目经历', '个人职责', 'textarea', 'projects.duty'],
  ['项目经历', '项目中职责', 'textarea', 'projects.duty'],
  ['项目经历', '项目成就', 'textarea', 'projects.achievement'],
  ['项目经历', '项目链接', 'text', null],
  // 校园、社会实践
  ['校园经历', '组织名称', 'text', 'studentLeadership.organization'],
  ['学生干部经历', '职务', 'text', 'studentLeadership.role'],
  ['学生干部经历', '担任职务', 'text', 'studentLeadership.role'],
  ['社团经历', '社团名称', 'text', 'studentLeadership.organization'],
  ['校园经历', '起止时间', 'date-range', 'studentLeadership.period'],
  ['在校职务', '职务名称', 'text', 'studentLeadership.role'],
  ['校园经历', '经历描述', 'textarea', 'studentLeadership.description'],
  ['社会实践', '实践名称', 'text', 'socialPractice.organization'],
  ['社会实践', '实践单位', 'text', 'socialPractice.organization'],
  ['社会实践经历', '担任角色', 'text', 'socialPractice.role'],
  ['社会实践', '实践内容', 'textarea', 'socialPractice.description'],
  ['社会实践', '开始时间', 'date', 'socialPractice.start'],
  // 语言、证书、奖励、技能
  ['语言能力', '外语语种', 'select', 'languages.language'],
  ['语言能力', '语言类型', 'select', 'languages.language'],
  ['外语水平', '等级考试', 'select', 'languages.certificate'],
  ['语言能力', '证书/等级', 'select', 'languages.certificate'],
  ['语言能力', '考试分数', 'text', 'languages.score'],
  ['语言能力', '听说', 'select', 'languages.listenSpeak'],
  ['语言能力', '读写', 'select', 'languages.readWrite'],
  ['获奖情况', '奖项', 'text', 'honors.name'],
  ['获奖经历', '获奖名称', 'text', 'honors.name'],
  ['荣誉奖励', '奖励/荣誉名称', 'text', 'honors.name'],
  ['获奖情况', '获奖日期', 'date', 'honors.date'],
  ['荣誉奖励', '颁发日期', 'date', 'honors.date'],
  ['获奖情况', '奖项级别', 'select', 'honors.level'],
  ['获奖情况', '奖项等级', 'select', 'honors.grade'],
  ['获奖情况', '颁奖机构', 'text', 'honors.issuer'],
  ['获奖情况', '颁发单位', 'text', 'honors.issuer'],
  ['获奖情况', '奖项描述', 'textarea', 'honors.description'],
  ['证书信息', '证书名', 'text', 'certificates.name'],
  ['证书信息', '获得时间', 'date', 'certificates.date'],
  ['资格证书', '发证日期', 'date', 'certificates.date'],
  ['证书信息', '证书编号', 'text', null],
  ['专业技能', '技能描述', 'textarea', null],
  ['专业技能', '熟练度', 'select', 'skills.level'],
  ['自我评价', '自我评价', 'textarea', 'textTemplates.selfAssessment'],
  ['自我介绍', '个人优势', 'textarea', 'textTemplates.selfAssessment'],
];

export function recognized([section, label, kind]: Row): string | null {
  const g = guessSection(section).collection;
  const scope = g === 'manual' ? 'single' : g;
  const ev = bestMatch(fd({ label, section, kind }), scope).evidence;
  return ev && levelFromScore(ev.score) !== 'low' ? ev.rule.key : null;
}

describe('字段叫法语料', () => {
  it('命中率', () => {
    const wrong = CORPUS.map((r) => [r, recognized(r)] as const).filter(([r, got]) => got !== r[3]);
    const pos = CORPUS.filter((r) => r[3]);
    const hit = pos.filter((r) => recognized(r) === r[3]).length;
    if (process.env.CORPUS) console.log(`命中 ${hit}/${pos.length}，误认 ${wrong.filter(([, g]) => g).length}`);
    expect(wrong.map(([r, got]) => `${r[0]} / ${r[1]}（${r[2]}）→ ${got}，应为 ${r[3]}`)).toEqual([]);
  });
});

const choices = (label: string, section: string, options: string[], profile = sampleProfile(), record?: PlanContext['record']) =>
  buildPlan([fd({ label, section, kind: 'select', options })], { profile, collection: record ? 'education' : 'single', record })[0];

describe('新增对应的取值', () => {
  it('“是否全日制”“是否统招”是非题按档案换成是/否；不是是非题时仍按原来的叫法', () => {
    const edu = { ...sampleProfile().education[0], studyMode: 'part-time', admissionType: 'unified' } as unknown as PlanContext['record'];
    expect(choices('是否全日制', '教育经历', ['是', '否'], undefined, edu)).toMatchObject({ level: 'high', value: { text: '否' } });
    expect(choices('学习形式', '教育经历', ['全日制', '非全日制'], undefined, edu)).toMatchObject({ level: 'high', value: { text: '非全日制' } });
    expect(choices('是否统招', '教育经历', ['是', '否'], undefined, edu)).toMatchObject({ level: 'high', value: { text: '是' } });
  });

  it('期望薪资：选项按数字对档位，对不上就跳过', () => {
    const p = sampleProfile();
    p.intention = { ...p.intention, salaryMin: 8000, salaryMax: 12000 };
    expect(choices('期望薪资', '求职意向', ['5k-8k', '8k-12k', '12k-20k'], p)).toMatchObject({ level: 'medium', candidates: [{ display: '8k-12k' }] });
    expect(choices('期望薪资', '求职意向', ['5千以下', '6000-10000元/月', '1万-1.5万'], p)).toMatchObject({ level: 'medium', candidates: [{ display: '6000-10000元/月' }] });
    expect(choices('期望薪资', '求职意向', ['10万以下/年', '10-20万/年'], p)).toMatchObject({ level: 'skip', skipReason: 'no-option' });
    expect(['8-12K', '8千-1.2万', '面议', '20k以上'].map(salaryRange)).toEqual([[8000, 12000], [8000, 12000], undefined, [20000, Infinity]]);
  });

  it('英语水平取最高一张；四六级没过 425 的不算', () => {
    const p = sampleProfile();
    p.languages = [{ id: 'a', language: '英语', certificate: 'CET4', score: '520' }, { id: 'b', language: '英语', certificate: 'CET6', score: '401' }];
    expect(choices('英语水平', '基本信息', ['英语四级', '英语六级'], p)).toMatchObject({ level: 'medium', candidates: [{ display: '英语四级' }] });
  });

  it('学生干部经历、社会实践用各自的档案记录，不再拿工作经历去填', () => {
    const p = sampleProfile();
    p.studentLeadership = [{ id: 'lead-1', organization: '校学生会', role: '部长', start: '2023-09', end: '2024-06' }];
    const plan = buildPlan([fd({ label: '组织名称', section: '校园经历' }), fd({ label: '职务', section: '校园经历' }), fd({ label: '起止时间', section: '校园经历', kind: 'date-range', datePrecision: 'month' })],
      { profile: p, collection: 'studentLeadership', record: p.studentLeadership[0] as unknown as PlanContext['record'] });
    expect(plan.map((i) => i.level)).toEqual(['high', 'high', 'high']);
    expect(plan[0].value).toEqual({ t: 'text', text: '校学生会' });
    expect(guessSection('社会实践').collection).toBe('socialPractice');
    expect(guessSection('实习/社会实践').collection).toBe('work');
    expect(guessSection('在校学习经历').collection).toBe('education');
  });
});
