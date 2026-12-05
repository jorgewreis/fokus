import type { VerifiedCloudIdentity } from './index.js';

export interface CloudOidcVerifier {
  verify(idToken: string, expectedNonce: string): Promise<VerifiedCloudIdentity & { tokenId: string; tokenExpiresAt: number }>;
}

export declare function createCloudOidcVerifier(options: {
  issuer: string;
  audience: string;
  fetcher?: typeof fetch;
  allowLoopbackHttp?: boolean;
  now?: () => number;
}): CloudOidcVerifier;
