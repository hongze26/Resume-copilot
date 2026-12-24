// 页面上只允许本人处理的字段，优先于定制映射和手填记忆。
import { norm } from '../normalize/text';
import type { FieldDescriptor } from './types';

export function identityNumber(f: FieldDescriptor): boolean {
  const name = norm(f.label);
  if (/证件(号码)?类型|证件种类/.test(name)) return false;
  return /身份证|证件号|护照号|通行证号|idcard|passportno|passportnumber|idnumber/.test(name) ||
    /^(identifiednumber|idcard(no|number)?|idnumber|passport(no|number))$/.test(norm(f.id ?? f.name).replace(/_/g, ''));
}

export function privateField(f: FieldDescriptor): boolean {
  return identityNumber(f) || /政治|党派|入党|婚姻|婚否|户籍|户口|健康|证件|密码|验证码|签名|声明|承诺|手机|电话|紧急联系人|与本人关系/.test(norm(f.label));
}
