export function accountCredentials(
  email: string,
  password: string,
  create = false,
) {
  const address = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))
    throw Error("Enter a valid email address.");
  if (!password.length) throw Error("Enter your password.");
  if (create && password.length < 8)
    throw Error("Use at least 8 characters for your new password.");
  return { email: address, password };
}
