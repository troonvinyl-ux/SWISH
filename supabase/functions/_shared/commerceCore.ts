export function commerceChecked<T>(value:{data:T;error:{message:string}|null}):NonNullable<T>{if(value.error)throw new Error(value.error.message);return value.data as NonNullable<T>;}
export const commerceUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type CommerceBody=Record<string,any>;
