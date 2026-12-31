// A pretend passkey device for the tests: it registers and signs as a real one does.
import crypto from 'node:crypto';

// Minimal deterministic CBOR encoder for test authenticator attestation objects.
function cborHeader(major, length) {
  const m = major << 5;
  if (length < 24) return Buffer.from([m | length]);
  if (length < 0x100) return Buffer.from([m | 24, length]);
  if (length < 0x10000) return Buffer.from([m | 25, length >> 8, length & 0xff]);
  throw new Error('CBOR length too large for test helper');
}

function cborEncode(val) {
  if (typeof val === 'number') {
    return val >= 0 ? cborHeader(0, val) : cborHeader(1, -1 - val);
  }
  if (Buffer.isBuffer(val)) return Buffer.concat([cborHeader(2, val.length), val]);
  if (typeof val === 'string') {
    const b = Buffer.from(val, 'utf8');
    return Buffer.concat([cborHeader(3, b.length), b]);
  }
  if (val instanceof Map) {
    const parts = [cborHeader(5, val.size)];
    for (const [k, v] of val.entries()) parts.push(cborEncode(k), cborEncode(v));
    return Buffer.concat(parts);
  }
  if (val && typeof val === 'object') {
    const entries = Object.entries(val);
    const parts = [cborHeader(5, entries.length)];
    for (const [k, v] of entries) parts.push(cborEncode(k), cborEncode(v));
    return Buffer.concat(parts);
  }
  throw new Error(`Unsupported CBOR type: ${typeof val}`);
}

function uuidToBytes(uuid) {
  return Buffer.from(uuid.replace(/-/g, ''), 'hex');
}

export function createVirtualP256Authenticator({ aaguid = 'bada5566-a7aa-401f-bd96-45619a55120d' } = {}) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const credentialId = crypto.randomBytes(32);
  const coseKey = new Map([
    [1, 2], // kty: EC2
    [3, -7], // alg: ES256
    [-1, 1], // crv: P-256
    [-2, Buffer.from(jwk.x, 'base64url')],
    [-3, Buffer.from(jwk.y, 'base64url')],
  ]);
  const coseBytes = cborEncode(coseKey);
  let counter = 0;

  return {
    credentialIdB64: credentialId.toString('base64url'),
    register({ challenge, origin, rpId }) {
      const rpIdHash = crypto.createHash('sha256').update(rpId).digest();
      const flags = Buffer.from([0x45]); // UP (0x01) + UV (0x04) + AT (0x40)
      const countBuf = Buffer.alloc(4);
      countBuf.writeUInt32BE(counter, 0);
      const lenBuf = Buffer.alloc(2);
      lenBuf.writeUInt16BE(credentialId.length, 0);
      const authData = Buffer.concat([rpIdHash, flags, countBuf, uuidToBytes(aaguid), lenBuf, credentialId, coseBytes]);
      const attestationObject = cborEncode({ fmt: 'none', attStmt: {}, authData });
      const clientDataJSON = Buffer.from(
        JSON.stringify({ type: 'webauthn.create', challenge, origin, crossOrigin: false }),
      );
      return {
        id: credentialId.toString('base64url'),
        rawId: credentialId.toString('base64url'),
        type: 'public-key',
        response: {
          clientDataJSON: clientDataJSON.toString('base64url'),
          attestationObject: attestationObject.toString('base64url'),
          transports: ['internal', 'hybrid'],
        },
        clientExtensionResults: {},
      };
    },
    assert({ challenge, origin, rpId, incrementCounter = true }) {
      if (incrementCounter) counter += 1;
      const rpIdHash = crypto.createHash('sha256').update(rpId).digest();
      const flags = Buffer.from([0x05]); // UP (0x01) + UV (0x04)
      const countBuf = Buffer.alloc(4);
      countBuf.writeUInt32BE(counter, 0);
      const authData = Buffer.concat([rpIdHash, flags, countBuf]);
      const clientDataJSON = Buffer.from(
        JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false }),
      );
      const clientDataHash = crypto.createHash('sha256').update(clientDataJSON).digest();
      const signature = crypto.sign('sha256', Buffer.concat([authData, clientDataHash]), privateKey);
      return {
        id: credentialId.toString('base64url'),
        rawId: credentialId.toString('base64url'),
        type: 'public-key',
        response: {
          clientDataJSON: clientDataJSON.toString('base64url'),
          authenticatorData: authData.toString('base64url'),
          signature: signature.toString('base64url'),
        },
        clientExtensionResults: {},
      };
    },
  };
}
