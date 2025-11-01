export function isUuidV4(id: string): boolean {
  const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return uuidV4.test(id);
}

export function nowPlusSeconds(seconds: number): Date {
  return new Date(Date.now() + seconds * 1000);
}

export function base64urlRandom(bytes = 32): string {
  const arr = new Uint8Array(bytes);
  // In Node 18+, global crypto is available
  crypto.getRandomValues(arr);
  return Buffer.from(arr).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function uuidv4(): string {
  // Node 18+ provides crypto.randomUUID()
  return crypto.randomUUID();
}
