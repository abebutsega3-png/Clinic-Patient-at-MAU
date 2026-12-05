const controlCharacters = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const readText = (body, field, { label, required, minLength = 0, maxLength, allowNewlines = false }) => {
  const rawValue = body[field];
  if ((rawValue === undefined || rawValue === null || rawValue === '') && !required) {
    return { value: null };
  }
  if (typeof rawValue !== 'string') {
    return { error: `${label} must be text.` };
  }

  const value = rawValue.replace(controlCharacters, '').trim();
  if (!value && !required) return { value: null };
  if (!value) return { error: `${label} is required.` };
  if (value.length < minLength) {
    return { error: `${label} must be at least ${minLength} characters.` };
  }
  if (value.length > maxLength) {
    return { error: `${label} must be no more than ${maxLength} characters.` };
  }

  if (!allowNewlines && /[\r\n]/.test(value)) {
    return { error: `${label} must be a single line.` };
  }
  return { value };
};

export function validateContactMessage(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { valid: false, data: null, errors: ['A message payload is required.'] };
  }

  const definitions = {
    fullName: { label: 'Full name', required: true, minLength: 2, maxLength: 120 },
    studentId: { label: 'Student ID', required: false, maxLength: 50 },
    email: { label: 'Email address', required: true, maxLength: 254 },
    phone: { label: 'Phone number', required: false, maxLength: 30 },
    subject: { label: 'Subject', required: true, minLength: 3, maxLength: 160 },
    message: { label: 'Message', required: true, minLength: 5, maxLength: 4000, allowNewlines: true },
  };
  const data = {};
  const errors = [];

  for (const [field, rules] of Object.entries(definitions)) {
    const result = readText(body, field, rules);
    if (result.error) {
      errors.push(result.error);
    } else {
      data[field] = result.value;
    }
  }

  if (data.email && !emailPattern.test(data.email)) {
    errors.push('Enter a valid email address.');
  } else if (data.email) {
    data.email = data.email.toLowerCase();
  }

  return {
    valid: errors.length === 0,
    data: errors.length === 0 ? data : null,
    errors,
  };
}
