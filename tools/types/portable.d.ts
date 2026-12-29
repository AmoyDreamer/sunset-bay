// Only these host APIs are shared by LAN, browser, and Workers.
// Each consumer also checks the modules against its native platform declarations.
declare function btoa(data: string): string;
declare function atob(data: string): string;
declare const performance: { now(): number };
declare const crypto: { getRandomValues<T extends Uint8Array>(data: T): T };
