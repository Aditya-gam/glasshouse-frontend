/**
 * Backend routes that are published but not built yet (they answer 501). A screen offers a
 * control only when its route works, and says so otherwise. Each backend task flips its own
 * entry: upload = W2, erasure = W3, retention = W4, export = W5.
 */
export interface Capabilities {
  upload: boolean;
  erasure: boolean;
  retention: boolean;
  export: boolean;
}

export const CAPABILITIES: Capabilities = {
  upload: false,
  erasure: false,
  retention: false,
  export: false,
};
