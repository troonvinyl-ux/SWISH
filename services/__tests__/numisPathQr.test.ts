import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from '@zxing/library';
import { coinLabelCode, findCoinByLabel, coinLabelHtml, type CollectionCoin } from '../coinCollectionTools';
import { buildCoinLabelMatrices } from '../coinLabelQr';
const id='01234567-89ab-cdef-0123-456789abcdef';
const coin:CollectionCoin={id,specialistId:'coins',inventoryTab:'stock',canonicalTitle:'Silver coin',customNotes:'private note'};
describe('NumisPath QR labels',()=>{
  test('only encodes a versioned canonical UUID, no URL or account data',()=>{
    expect(coinLabelCode(id)).toBe('numispath:v1:'+id);
    expect(()=>coinLabelCode('https://example.com')).toThrow();
  });
  test('lookup is exact, restricted to the provided available coin snapshot',()=>{
    const code=coinLabelCode(id);
    expect(findCoinByLabel([coin],code)).toEqual(coin);
    expect(findCoinByLabel([],code)).toBeUndefined();
    expect(findCoinByLabel([{...coin,inventoryTab:'sold'}],code)).toBeUndefined();
    expect(findCoinByLabel([{...coin,specialistId:'tech'}],code)).toBeUndefined();
    expect(findCoinByLabel([coin],'https://example.com/'+id)).toBeUndefined();
    expect(findCoinByLabel([coin],code+'?x=1')).toBeUndefined();
  });
  test('generates a local QR matrix and embeds it without external URLs or private notes',()=>{
    const matrices=buildCoinLabelMatrices([coin]);
    const matrix=matrices.get(id)!;
    expect(matrix.size).toBeGreaterThan(21);
    expect(matrix.path).toMatch(/^M/);
    const scale=5, width=matrix.size*scale;
    const pixels=new Uint8ClampedArray(width*width).fill(255);
    for (const match of matrix.path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) {
      const x=Number(match[1])*scale, y=Number(match[2])*scale;
      for(let dy=0;dy<scale;dy++) pixels.fill(0,(y+dy)*width+x,(y+dy)*width+x+scale);
    }
    const bitmap=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels,width,width)));
    expect(new QRCodeReader().decode(bitmap,new Map()).getText()).toBe(coinLabelCode(id));
    const html=coinLabelHtml([coin],matrices);
    expect(html).toContain('class="qr"');
    expect(html).toContain(matrix.path);
    expect(html).not.toContain('private note');
    expect(html).not.toContain('<script');
    expect(()=>coinLabelHtml([coin],new Map())).toThrow();
    expect(coinLabelHtml([coin])).not.toContain('class="qr"');
  });
});
