export interface HealthResponse {
  status: 'ok';
  service: 'law-api';
}

export declare const healthResponseSchema: {
  type: 'object';
  additionalProperties: false;
  required: readonly ['status', 'service'];
  properties: {
    status: { type: 'string'; const: 'ok' };
    service: { type: 'string'; const: 'law-api' };
  };
};
