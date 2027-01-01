export interface WhatsAppPolicyInput {
  number: string;
  holderName?: string;
  mode?: string;
  premium?: number;
  nextDue?: string; // FUP (MM/YYYY or DD/MM/YYYY)
  status?: string;
}

export interface WhatsAppQueueItem {
  policyNumber: string;
  holderName: string;
  phone: string;
  mode: string;
  fup: string;
  statusType: 'upcoming' | 'grace' | 'lapsed';
  url: string;
  message: string;
}

const AGENT_SIGNATURE = `ਹੋਰ ਜਾਣਕਾਰੀ ਲਈ ਸੰਪਰਕ ਕਰੋ:\nਦੀਪਕ LIC ਲੌਂਗੋਵਾਲ\nਮੋਬ: 94646 30345\n\nFor more details, contact:\nDeepak LIC Longowal\nMob: 94646 30345`;

const getModeStepMonths = (mode?: string): number => {
  const m = (mode || '').toLowerCase();
  if (m.includes('y') && !m.includes('half') && !m.includes('mly') && !m.includes('qly')) return 12;
  if (m.includes('hly') || m.includes('half')) return 6;
  if (m.includes('qly') || m.includes('quarter')) return 3;
  return 1; // Monthly
};

const parseFupDate = (fup?: string): Date | null => {
  if (!fup) return null;
  const clean = fup.trim();
  const mmYyyy = clean.match(/^(\d{1,2})\/(\d{4})$/);
  if (mmYyyy) return new Date(Number(mmYyyy[2]), Number(mmYyyy[1]) - 1, 1);
  const ddMmYyyy = clean.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddMmYyyy) return new Date(Number(ddMmYyyy[3]), Number(ddMmYyyy[2]) - 1, Number(ddMmYyyy[1]));
  const parsed = new Date(clean);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const formatMonthYear = (d: Date) =>
  `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;

export const cleanPhoneNumber = (phone?: string): string => {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? `91${digits}` : '';
};

export const buildPolicyWhatsAppMessage = (
  policy: WhatsAppPolicyInput,
  internalMonthlyRate = 0.01 // ਸਿਰਫ਼ ਅੰਦਰੂਨੀ ਅੰਦਾਜ਼ਨ ਗਣਨਾ ਲਈ (ਮੈਸੇਜ ਵਿੱਚ ਦਰ ਨਹੀਂ ਦਿਖੇਗੀ)
): { statusType: 'upcoming' | 'grace' | 'lapsed'; message: string } => {
  const prem = Number(policy.premium) || 0;
  const modeText = policy.mode || '-';
  const name = policy.holderName || 'Policyholder';
  const fupText = policy.nextDue || '-';
  const stepMonths = getModeStepMonths(policy.mode);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const fupDate = parseFupDate(policy.nextDue);
  const statusStr = (policy.status || '').toLowerCase();

  let statusType: 'upcoming' | 'grace' | 'lapsed' = 'upcoming';
  let pendingCount = 0;
  let approxLateFee = 0;
  let nextDueAfter: Date | null = fupDate ? new Date(fupDate) : null;

  if (statusStr.includes('lapse')) {
    statusType = 'lapsed';
  }

  if (fupDate) {
    const diffDays = Math.floor((today.getTime() - fupDate.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays <= 0 && statusType !== 'lapsed') {
      statusType = 'upcoming';
    } else if (diffDays > 0 && diffDays <= 30 && statusType !== 'lapsed') {
      statusType = 'grace';
    } else if (diffDays > 30) {
      statusType = 'lapsed';
    }

    if (fupDate <= today) {
      const cursor = new Date(fupDate);
      while (cursor <= today) {
        pendingCount += 1;
        const monthsLate = Math.max(
          0,
          (today.getFullYear() - cursor.getFullYear()) * 12 + (today.getMonth() - cursor.getMonth())
        );
        approxLateFee += prem * internalMonthlyRate * monthsLate;
        cursor.setMonth(cursor.getMonth() + stepMonths);
      }
      nextDueAfter = cursor;
    }
  }

  // 1) Inforce - ਆਉਣ ਵਾਲੀ ਕਿਸ਼ਤ (ਕੋਈ ਲੇਟ ਫੀਸ ਨਹੀਂ)
  if (statusType === 'upcoming') {
    const msg = [
      `ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ ਜੀ,`,
      `ਤੁਹਾਡੀ LIC ਪਾਲਿਸੀ ਦੀ ਆਉਣ ਵਾਲੀ ਕਿਸ਼ਤ (Due) ਦੀ ਜਾਣਕਾਰੀ ਹੇਠ ਲਿਖੇ ਅਨੁਸਾਰ ਹੈ:`,
      ``,
      `*Policy No:* ${policy.number}`,
      `*Name:* ${name}`,
      `*FUP / Due Date:* ${fupText}`,
      `*Mode:* ${modeText} | *Premium:* ₹${prem.toLocaleString('en-IN')}`,
      ``,
      `Hello, this is a friendly reminder that your LIC policy premium of *₹${prem.toLocaleString('en-IN')}* is due on *${fupText}*.`,
      ``,
      AGENT_SIGNATURE,
    ].join('\n');
    return { statusType, message: msg };
  }

  // 2) Inforce - Grace Period (30 ਦਿਨਾਂ ਦਾ ਸਮਾਂ)
  if (statusType === 'grace') {
    const msg = [
      `ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ ਜੀ,`,
      `ਤੁਹਾਡੀ LIC ਪਾਲਿਸੀ ਦੀ ਕਿਸ਼ਤ ਡਿਊ ਹੋ ਚੁੱਕੀ ਹੈ। ਲੇਟ ਫੀਸ ਅਤੇ ਪਾਲਿਸੀ ਬੰਦ ਹੋਣ ਤੋਂ ਬਚਣ ਲਈ ਤੁਹਾਡੇ ਕੋਲ *30 ਦਿਨਾਂ ਦਾ ਗ੍ਰੇਸ ਪੀਰੀਅਡ* ਹੈ — ਕਿਰਪਾ ਕਰਕੇ ਜਲਦੀ ਕਿਸ਼ਤ ਭਰ ਦਿਓ।`,
      ``,
      `*Policy No:* ${policy.number}`,
      `*Name:* ${name}`,
      `*FUP / Due Date:* ${fupText}`,
      `*Mode:* ${modeText} | *Premium:* ₹${prem.toLocaleString('en-IN')}`,
      ``,
      `Hello, your LIC premium of *₹${prem.toLocaleString('en-IN')}* (Due: *${fupText}*) is in the *30-day grace period*. Please pay soon to avoid late fees or policy lapse.`,
      ``,
      AGENT_SIGNATURE,
    ].join('\n');
    return { statusType, message: msg };
  }

  // 3) Lapsed - ਅੰਦਾਜ਼ਨ ਲੇਟ ਫੀਸ ਸਮੇਤ (ਦਰ ਨਹੀਂ ਲਿਖੀ ਗਈ)
  const count = pendingCount > 0 ? pendingCount : 1;
  const baseDue = count * prem;
  const roundedLateFee = Math.round(approxLateFee);
  const grandTotal = Math.round(baseDue + roundedLateFee);

  const msg = [
    `⚠️ *LIC Policy Revival / Due Reminder*`,
    `ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ ਜੀ, ਤੁਹਾਡੀ LIC ਪਾਲਿਸੀ ਲੈਪਸ (ਬੰਦ/ਓਵਰਡਿਊ) ਹੈ। ਇਸ ਨੂੰ ਦੁਬਾਰਾ ਚਾਲੂ ਕਰਵਾਉਣ ਦਾ ਅੰਦਾਜ਼ਨ ਹਿਸਾਬ ਹੇਠਾਂ ਹੈ:`,
    ``,
    `*Policy No:* ${policy.number}`,
    `*Name:* ${name}`,
    `*Mode:* ${modeText} | *Inst. Prem:* ₹${prem.toLocaleString('en-IN')}`,
    `--------------------------------`,
    `*Pending Installments:* ${count} (₹${baseDue.toLocaleString('en-IN')})`,
    `*Approx. Late Fee (ਅੰਦਾਜ਼ਨ ਲੇਟ ਫੀਸ):* ~₹${roundedLateFee.toLocaleString('en-IN')}`,
    `*Approx. Total Payable (ਕੁੱਲ ਅੰਦਾਜ਼ਨ ਰਕਮ):* *₹${grandTotal.toLocaleString('en-IN')}*`,
    `--------------------------------`,
    `*Unpaid FUP:* ${fupText}`,
    ...(nextDueAfter ? [`*Next Due After Payment:* ${formatMonthYear(nextDueAfter)}`] : []),
    ``,
    `*(ਨੋਟ: ਇਹ ਰਕਮ ਅੰਦਾਜ਼ਨ ਹੈ, ਸਹੀ ਰਕਮ ਭਰਨ ਵਾਲੇ ਦਿਨ LIC ਦਫ਼ਤਰ/ਪੋਰਟਲ ਤੋਂ ਪੱਕੀ ਹੋਵੇਗੀ।)*`,
    ``,
    AGENT_SIGNATURE,
  ].join('\n');

  return { statusType, message: msg };
};

export const buildPolicyWhatsAppUrl = (
  phone?: string,
  policy?: WhatsAppPolicyInput
): string | null => {
  const fullPhone = cleanPhoneNumber(phone);
  if (!fullPhone || !policy) return null; // ਨੰਬਰ ਨਾ ਹੋਵੇ ਤਾਂ ਆਪਣੇ-ਆਪ skip
  const { message } = buildPolicyWhatsAppMessage(policy);
  return `https://wa.me/${fullPhone}?text=${encodeURIComponent(message)}`;
};

// ਬਲਕ Queue (Send Next) ਲਈ — ਸਿਰਫ਼ ਉਹੀ ਪਾਲਿਸੀਆਂ ਜਿਨ੍ਹਾਂ ਦਾ ਮੋਬਾਈਲ ਨੰਬਰ ਹੈ
export const buildWhatsAppQueue = (
  items: Array<{ phone?: string; policy: WhatsAppPolicyInput }>
): WhatsAppQueueItem[] => {
  const queue: WhatsAppQueueItem[] = [];
  for (const item of items) {
    const fullPhone = cleanPhoneNumber(item.phone);
    if (!fullPhone) continue; // ਨੰਬਰ ਨਾ ਹੋਵੇ ਤਾਂ skip
    const { statusType, message } = buildPolicyWhatsAppMessage(item.policy);
    queue.push({
      policyNumber: item.policy.number,
      holderName: item.policy.holderName || 'Policyholder',
      phone: fullPhone,
      mode: item.policy.mode || '-',
      fup: item.policy.nextDue || '-',
      statusType,
      url: `https://wa.me/${fullPhone}?text=${encodeURIComponent(message)}`,
      message,
    });
  }
  return queue;
};

// WhatsApp Broadcast ਲਈ Phone Contacts (.vcf) ਫਾਈਲ ਡਾਊਨਲੋਡ ਕਰਨ ਵਾਸਤੇ
export const downloadContactsVcf = (
  items: Array<{ phone?: string; policy: WhatsAppPolicyInput }>,
  fileName = 'LIC_WhatsApp_Contacts.vcf'
) => {
  const seen = new Set<string>();
  const vcards: string[] = [];

  for (const { phone, policy } of items) {
    const fullPhone = cleanPhoneNumber(phone);
    if (!fullPhone || seen.has(fullPhone)) continue;
    seen.add(fullPhone);

    const prefix = policy.mode ? `LIC ${policy.mode}` : 'LIC';
    const displayName = `${prefix} - ${policy.holderName || policy.number}`;
    vcards.push(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${displayName}`,
        `TEL;TYPE=CELL:+${fullPhone}`,
        `NOTE:Policy No: ${policy.number}`,
        'END:VCARD',
      ].join('\n')
    );
  }

  if (!vcards.length) return;
  const blob = new Blob([vcards.join('\n')], { type: 'text/vcard;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};