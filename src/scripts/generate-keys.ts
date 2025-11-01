import { generateKeyPair } from 'crypto';

function generateRSA() {
  return new Promise<{ privateKey: string; publicKey: string }>((resolve, reject) => {
    generateKeyPair(
      'rsa',
      {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
      },
      (err, publicKey, privateKey) => {
        if (err) return reject(err);
        resolve({ privateKey, publicKey });
      }
    );
  });
}

(async () => {
  const { privateKey, publicKey } = await generateRSA();
  // Print .env-ready single-line assignments with JSON-escaped PEMs
  console.log(`RSA_PRIVATE_KEY=${JSON.stringify(privateKey)}`);
  console.log(`RSA_PUBLIC_KEY=${JSON.stringify(publicKey)}`);
})();
