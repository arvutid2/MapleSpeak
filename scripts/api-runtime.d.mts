export const apiContractVersion: number;
export function apiBuildId(root?: string): string;
export function isProjectApiProcess(process: { ProcessId?: number; CommandLine?: string; ExecutablePath?: string } | null, root: string): boolean;
