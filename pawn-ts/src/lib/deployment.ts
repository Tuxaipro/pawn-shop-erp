/**
 * One codebase, two ways to run it:
 * - saas:   Cyberzio-hosted, many shops (tenants) in one database.
 * - onprem: installed at one customer, a single shop (tenant 1), needs a licence file.
 */
export type DeploymentMode = 'saas' | 'onprem';

export function getDeploymentMode(): DeploymentMode {
  const v = (process.env.DEPLOYMENT_MODE ?? 'saas').trim().toLowerCase();
  if (v !== 'saas' && v !== 'onprem') {
    throw new Error(`DEPLOYMENT_MODE must be "saas" or "onprem" (got "${v}")`);
  }
  return v;
}

export const isOnPrem = () => getDeploymentMode() === 'onprem';
