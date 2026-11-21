declare module "zipcodes" {
  export type ZipRecord = {
    zip: string;
    latitude: number;
    longitude: number;
    city: string;
    state: string;
    country: string;
  };
  export function lookup(zip: string | number): ZipRecord | undefined;
  export const codes: Record<string, ZipRecord>;
  const zipcodes: { lookup: typeof lookup; codes: typeof codes };
  export default zipcodes;
}
