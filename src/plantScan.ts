export interface PlantScanResult {
  candidatePixels: number;
  discolorationPercent: number;
  status: "possible-discoloration" | "no-strong-discoloration" | "not-enough-leaf-color";
  symptoms: PlantSymptom[];
  yellowingPercent: number;
  brownSpotPercent: number;
  darkPatchPercent: number;
}

export type PlantSymptom = "yellowing leaves" | "brown spots" | "possible leaf damage or shadow";

export function analyzePlantImage(image: ImageData): PlantScanResult {
  const { data, width, height } = image;
  const left = Math.floor(width * 0.2);
  const right = Math.ceil(width * 0.8);
  const top = Math.floor(height * 0.15);
  const bottom = Math.ceil(height * 0.85);
  let candidatePixels = 0;
  let yellowPixels = 0;
  let brownPixels = 0;
  let darkPixels = 0;

  for (let y = top; y < bottom; y += 4) {
    for (let x = left; x < right; x += 4) {
      const index = (y * width + x) * 4;
      const red = data[index] / 255;
      const green = data[index + 1] / 255;
      const blue = data[index + 2] / 255;
      const max = Math.max(red, green, blue);
      const min = Math.min(red, green, blue);
      const delta = max - min;
      if (max < 0.15 || delta / max < 0.18) continue;

      let hue = 0;
      if (delta > 0) {
        if (max === red) hue = 60 * (((green - blue) / delta) % 6);
        else if (max === green) hue = 60 * ((blue - red) / delta + 2);
        else hue = 60 * ((red - green) / delta + 4);
      }
      if (hue < 0) hue += 360;

      if (hue >= 18 && hue <= 165) {
        candidatePixels += 1;
        if (hue >= 35 && hue <= 70) yellowPixels += 1;
        if (hue >= 8 && hue < 35 && max < 0.68) brownPixels += 1;
        if (max < 0.25) darkPixels += 1;
      }
    }
  }

  if (candidatePixels < 80) {
    return {
      candidatePixels,
      discolorationPercent: 0,
      status: "not-enough-leaf-color",
      symptoms: [],
      yellowingPercent: 0,
      brownSpotPercent: 0,
      darkPatchPercent: 0
    };
  }

  const yellowingPercent = Math.round((yellowPixels / candidatePixels) * 100);
  const brownSpotPercent = Math.round((brownPixels / candidatePixels) * 100);
  const darkPatchPercent = Math.round((darkPixels / candidatePixels) * 100);
  const discolorationPercent = yellowingPercent + brownSpotPercent;
  const symptoms: PlantSymptom[] = [];
  if (yellowingPercent >= 15) symptoms.push("yellowing leaves");
  if (brownSpotPercent >= 8) symptoms.push("brown spots");
  if (darkPatchPercent >= 12) symptoms.push("possible leaf damage or shadow");

  return {
    candidatePixels,
    discolorationPercent,
    status: symptoms.length > 0 ? "possible-discoloration" : "no-strong-discoloration",
    symptoms,
    yellowingPercent,
    brownSpotPercent,
    darkPatchPercent
  };
}
