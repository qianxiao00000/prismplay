/**
 * 提取海报主色调并降饱和度柔化，用于详情页顶部径向氛围光晕
 */
export async function extractAmbientColor(
  imageUrl?: string,
  fallbackSeed = 'prismplay'
): Promise<string> {
  const fallback = seedToAmbientRgb(fallbackSeed);
  if (!imageUrl) return fallback;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(fallback), 2500);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let r = 0;
        let g = 0;
        let b = 0;
        let weightSum = 0;

        for (let i = 0; i < data.length; i += 4) {
          const cr = data[i];
          const cg = data[i + 1];
          const cb = data[i + 2];
          const ca = data[i + 3];
          if (ca < 128) continue;

          // 忽略过暗或过白像素，突出画面主色调
          const max = Math.max(cr, cg, cb);
          const min = Math.min(cr, cg, cb);
          const lum = (max + min) / 2;
          if (lum < 25 || lum > 235) continue;

          const satWeight = (max - min) / 255 + 0.25;
          r += cr * satWeight;
          g += cg * satWeight;
          b += cb * satWeight;
          weightSum += satWeight;
        }

        if (weightSum === 0) {
          resolve(fallback);
          return;
        }

        // 低饱和度柔化混合深色底色，防止高饱和刺眼
        const avgR = r / weightSum;
        const avgG = g / weightSum;
        const avgB = b / weightSum;
        const gray = (avgR + avgG + avgB) / 3;

        const softR = Math.round(gray * 0.45 + avgR * 0.55);
        const softG = Math.round(gray * 0.45 + avgG * 0.55);
        const softB = Math.round(gray * 0.45 + avgB * 0.55);

        resolve(`${softR}, ${softG}, ${softB}`);
      } catch {
        resolve(fallback);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(fallback);
    };

    img.src = imageUrl;
  });
}

function seedToAmbientRgb(seed: string): string {
  const palette = [
    '56, 130, 185',
    '82, 118, 178',
    '64, 146, 168',
    '122, 102, 168',
    '150, 112, 92',
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return palette[hash % palette.length];
}
