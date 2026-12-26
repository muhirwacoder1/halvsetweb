export function internationalPhone(prefix: string, number: string): string {
  const value = number.trim().startsWith('+')
    ? number.trim().replace(/[\s()-]/g, '')
    : `${prefix.trim()}${number.replace(/[\s()-]/g, '').replace(/^0/, '')}`;
  if (!/^\+[1-9]\d{6,14}$/.test(value)) throw new Error('Enter a valid phone number and country code.');
  return value;
}
export function validateNewPassword(password: string, confirmation?: string) {
  // The ZONO development instance currently requires a minimum of 15 characters.
  if (password.length < 15) throw new Error('Use at least 15 characters for your password.');
  if (confirmation !== undefined && password !== confirmation) throw new Error('The passwords do not match.');
}
export function authErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'errors' in error) {
    const errors = (error as { errors?: { longMessage?: string; message?: string }[] }).errors;
    if (Array.isArray(errors) && errors[0]) return errors[0].longMessage || errors[0].message || 'Please check your details and try again.';
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}
