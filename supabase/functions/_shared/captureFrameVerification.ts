// Strictly validate persisted framing crops without trusting client metadata alone.
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';

const HASH = /^[a-f0-9]{64}$/;
export async function verifySavedCaptureFrame(client: any, uri: string, originals: string[], attributes: Record<string,any>, root: string, itemId: string, tenantId: string): Promise<boolean> {
 const frames = Array.isArray(attributes?._capture_frames) ? attributes._capture_frames : [];
 const frame = frames.find((value:any) => value?.version === 'sensor-frame-v1' && value.storageUri === uri && originals.includes(value.originalUri));
 if (!frame || typeof frame.hash !== 'string' || !HASH.test(frame.hash) || !Number.isFinite(frame.width) || frame.width <= 0 || !Number.isFinite(frame.height) || frame.height <= 0) return false;
 const prefix = `${root}/storage/v1/object/public/item-images/`;
 if (!uri.startsWith(prefix)) return false;
 const path = decodeURIComponent(uri.slice(prefix.length));
 if (path.includes('..') || !path.startsWith(`${itemId}/framed/`) || !path.endsWith(`_${frame.hash}.jpg`)) return false;
 const owned = await client.from('items').select('id, media').eq('id',itemId).eq('tenant_id',tenantId).maybeSingle();
 if (owned.error || !owned.data || JSON.stringify([...(owned.data.media ?? [])].sort()) !== JSON.stringify([...originals].sort())) return false;
 const read = await client.storage.from('item-images').download(path);
 if (read.error || !read.data) return false;
 const bytes = new Uint8Array(await read.data.arrayBuffer());
 if (bytes.length < 4 || bytes.length > 5 * 1024 * 1024 || bytes[0] !== 255 || bytes[1] !== 216) return false;
 const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(encodeBase64(bytes)));
 const hash = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2,'0')).join('');
 return hash === frame.hash;
}
