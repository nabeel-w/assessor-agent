import { dlopen, FFIType, ptr } from "bun:ffi";

/**
 * Windows containment for the parse worker (#85, decision 0007): the worker is put in a Job
 * Object of its own before it is sent any input, so every process it starts is in the job too.
 * The job kills the whole tree when it is closed, and the OS refuses memory past the job's limit,
 * counted over every process in it. This is the only file allowed to use `bun:ffi`
 * (tools/checks, location/native): it calls six kernel32 functions and nothing else.
 */

/** True where the worker is contained by a Job Object rather than a process group. */
export const usesJobObject = (platform: NodeJS.Platform = process.platform): boolean =>
  platform === "win32";

/** An open job holding the worker; `close` kills every process in it, once. */
export interface WorkerJob {
  readonly close: () => void;
}

const KERNEL32_SYMBOLS = {
  CreateJobObjectW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.ptr },
  SetInformationJobObject: {
    args: [FFIType.ptr, FFIType.i32, FFIType.ptr, FFIType.u32],
    returns: FFIType.i32,
  },
  OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.ptr },
  AssignProcessToJobObject: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  TerminateJobObject: { args: [FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
  CloseHandle: { args: [FFIType.ptr], returns: FFIType.i32 },
} as const;

type Kernel32 = ReturnType<typeof dlopen<typeof KERNEL32_SYMBOLS>>["symbols"];

/** `JobObjectExtendedLimitInformation`, the information class set below. */
const EXTENDED_LIMIT_INFORMATION = 9;
/** Size of `JOBOBJECT_EXTENDED_LIMIT_INFORMATION` and the offsets used, on 64-bit Windows. */
const INFO_BYTES = 144;
const LIMIT_FLAGS_OFFSET = 16;
const JOB_MEMORY_LIMIT_OFFSET = 120;
const LIMIT_JOB_MEMORY = 0x0200;
const LIMIT_DIE_ON_UNHANDLED_EXCEPTION = 0x0400;
const LIMIT_KILL_ON_JOB_CLOSE = 0x2000;
/** The rights `AssignProcessToJobObject` needs on the worker's handle. */
const PROCESS_SET_QUOTA = 0x0100;
const PROCESS_TERMINATE = 0x0001;

let kernel32: Kernel32 | undefined;

/** kernel32's functions, loaded on first use; undefined where they cannot be loaded. */
function loadKernel32(): Kernel32 | undefined {
  if (kernel32 !== undefined) return kernel32;
  try {
    kernel32 = dlopen("kernel32.dll", KERNEL32_SYMBOLS).symbols;
  } catch {
    return undefined;
  }
  return kernel32;
}

/** The job's limits: kill the tree on close, no error dialogs, at most `memoryBytes` in all. */
function limitInformation(memoryBytes: number): Uint8Array {
  const info = new Uint8Array(INFO_BYTES);
  const view = new DataView(info.buffer);
  const flags = LIMIT_KILL_ON_JOB_CLOSE | LIMIT_JOB_MEMORY | LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
  view.setUint32(LIMIT_FLAGS_OFFSET, flags, true);
  view.setBigUint64(JOB_MEMORY_LIMIT_OFFSET, BigInt(Math.floor(memoryBytes)), true);
  return info;
}

/**
 * Puts the process `pid` in a new job limited to `memoryBytes` of committed memory over the whole
 * tree. Returns undefined, with nothing left open, when any step fails: the caller then refuses
 * the parse (fails closed). Never throws.
 */
export function containInJob(pid: number, memoryBytes: number): WorkerJob | undefined {
  const k = loadKernel32();
  if (k === undefined) return undefined;
  try {
    const job = k.CreateJobObjectW(null, null);
    if (job === null) return undefined;
    const info = limitInformation(memoryBytes);
    const worker = k.OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, 0, pid);
    const assigned =
      worker !== null &&
      k.SetInformationJobObject(job, EXTENDED_LIMIT_INFORMATION, ptr(info), INFO_BYTES) !== 0 &&
      k.AssignProcessToJobObject(job, worker) !== 0;
    if (worker !== null) k.CloseHandle(worker);
    if (!assigned) {
      k.CloseHandle(job);
      return undefined;
    }
    let open = true;
    return {
      close: () => {
        if (!open) return;
        open = false;
        k.TerminateJobObject(job, 1);
        k.CloseHandle(job);
      },
    };
  } catch {
    return undefined;
  }
}
