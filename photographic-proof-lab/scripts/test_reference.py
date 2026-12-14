import importlib.util, tempfile, unittest
from pathlib import Path
from PIL import Image, ImageDraw
import numpy as np
spec=importlib.util.spec_from_file_location('reference',Path(__file__).with_name('reference.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class TestRender(unittest.TestCase):
    def test_non_circular_mask_and_canvas(self):
        # Synthetic test of render contract only, never photographic acceptance.
        im=Image.new('RGB',(200,160),(90,80,70));a=Image.new('L',im.size);ImageDraw.Draw(a).polygon([(35,30),(120,20),(170,80),(100,130),(35,110)],fill=255)
        with tempfile.TemporaryDirectory() as d:
            box=m.render(im,a,Path(d));self.assertEqual(box,(35,20,171,131));t=Image.open(Path(d)/'transparent.png');self.assertEqual(t.size,(1200,1200));self.assertEqual(t.mode,'RGBA');self.assertEqual(t.getpixel((0,0))[3],0);self.assertEqual(Image.open(Path(d)/'white.png').getpixel((0,0)),(255,255,255))
    def test_reject_full_frame(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):m.render(Image.new('RGB',(10,10)),Image.new('L',(10,10),255),Path(d))
    def test_reject_wrong_mask_size(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):m.render(Image.new('RGB',(10,10)),Image.new('L',(9,10),255),Path(d))
if __name__=='__main__': unittest.main()
