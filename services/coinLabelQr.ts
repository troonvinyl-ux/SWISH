import { BarcodeFormat, QRCodeWriter } from '@zxing/library';
import { coinLabelCode, type CollectionCoin, type LabelMatrix } from './coinCollectionTools';

/** Local QR encoding using the existing ZXing dependency. The writer includes a quiet zone. */
export function buildCoinLabelMatrices(coins: readonly CollectionCoin[]): Map<string, LabelMatrix> {
  const writer = new QRCodeWriter();
  const matrices = new Map<string, LabelMatrix>();
  for (const coin of coins) {
    const matrix = writer.encode(coinLabelCode(coin.id), BarcodeFormat.QR_CODE, 0, 0, new Map());
    const size = matrix.getWidth();
    if (size !== matrix.getHeight()) throw new Error('Invalid QR dimensions');
    let path = '';
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (matrix.get(x, y)) path += 'M' + x + ' ' + y + 'h1v1h-1z';
    }
    matrices.set(coin.id, {size, path});
  }
  return matrices;
}
