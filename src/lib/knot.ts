export type KnotMode = 0 | 1 | 2;

const { cos, sin, sqrt, abs, max, min } = Math;
const turn = 2 * Math.PI;
const clamp = (value: number) => max(0, min(value, 1));
const palette = [
  [24, 9, 66],
  [51, 14, 159],
  [100, 44, 246],
  [158, 104, 255],
  [189, 157, 255],
  [226, 210, 255],
  [250, 251, 255],
] as const;

export function createKnotRasterizer(width: number) {
  const depth = new Float32Array(width * width);
  const surface = new Uint8Array(width * width);
  const intersectionZ = new Float64Array(width * width);
  const pixels = new Uint8ClampedArray(width * width * 4);
  const projection = width / 8.5;

  return (mode: KnotMode, phase: number) => {
    depth.fill(-99);
    surface.fill(255);
    pixels.fill(0);
    const angle =
      (mode === 0 ? -0.33 : mode === 1 ? -0.53 : 0.38) + 0.16 * sin(phase);
    const roll = 0.32 + 0.32 * cos(phase);
    const ca = cos(angle),
      sa = sin(angle),
      cr = cos(roll),
      sr = sin(roll);

    function curve(t: number) {
      let x: number, y: number, z: number;
      if (mode === 0) {
        x = sin(t) + 2 * sin(2 * t);
        y = cos(t) - 2 * cos(2 * t);
        z = -1.28 * sin(3 * t);
      } else if (mode === 1) {
        x = 2.7 * sin(t);
        y = 1.75 * sin(2 * t);
        z = 1.45 * cos(t);
      } else {
        x = 2.28 * cos(t);
        y = 2.28 * sin(t);
        z = 1.25 * cos(t * 3);
      }
      const yr = y * cr - z * sr;
      return [x * ca - yr * sa, x * sa + yr * ca, y * sr + z * cr] as const;
    }

    const points = Array.from({ length: 180 }, (_, i) =>
      curve((i * turn) / 180),
    );
    const slices = mode === 0 ? 196 : 147;
    const radius = mode === 0 ? 0.85 : 0.89;
    const halfBox = Math.ceil((radius + 0.03) * projection);
    const shading = [];

    for (let i = 0; i < slices; i++) {
      const t = ((i + phase * 0.42) * turn) / slices;
      const [bx, by, bz] = curve(t);
      const [qx, qy, qz] = curve(t + 0.001);
      const dx = qx - bx,
        dy = qy - by,
        dz = qz - bz;
      const speed = Math.hypot(dx, dy, dz);
      const vx = dx / speed,
        vy = dy / speed,
        vz = dz / speed;
      let ao = 0;
      for (const [px, py, pz] of points) {
        if (pz > bz + 1.0) {
          const ds = (px - bx) ** 2 + (py - by) ** 2 + (pz - bz) ** 2;
          ao += 1 / (ds * ds);
        }
      }
      const occ = 1 - 0.42 * clamp(ao / 1.2);
      const thickness = 0.052 + ((speed * 1000 * turn) / slices) * 0.44;
      const cx = width / 2 + bx * projection,
        cy = width / 2 + by * projection;
      const k = (radius * radius) / (thickness * thickness) - 1;
      const f = 1 + k * vz * vz;
      const x0 = max(0, Math.floor(cx - halfBox)),
        x1 = min(cx + halfBox, width - 1);
      const wave = 0.1 * sin(t * 3);
      shading.push({ t, by, cx, cy, vx, vy, vz, occ, thickness, wave });

      // Intersect each row with the projected ellipse before evaluating its pixels.
      const xx = f + k * vx * vx,
        xy = k * vx * vy,
        yy = f + k * vy * vy;
      const invXX = 1 / xx,
        rowCurvature = yy - xy * xy * invXX;
      for (
        let y = max(0, Math.floor(cy - halfBox));
        y <= min(cy + halfBox, width - 1);
        y++
      ) {
        const Y = (y - cy) / projection;
        const bound = (f * radius * radius - rowCurvature * Y * Y) * invXX;
        if (bound < 0) continue;
        const center = cx - xy * Y * invXX * projection;
        const span = sqrt(bound) * projection;
        const end = min(x1, Math.ceil(center + span));
        for (let x = max(x0, Math.floor(center - span)); x <= end; x++) {
          const X = (x - cx) / projection;
          const g = X * vx + Y * vy,
            l = k * vz * g;
          const disc =
            l * l - f * (X * X + Y * Y + k * g * g - radius * radius);
          if (disc < 0) continue;
          const Z = (sqrt(disc) - l) / f,
            index = y * width + x;
          const z = bz + Z;
          if (z <= depth[index]) continue;
          depth[index] = z;
          surface[index] = i;
          intersectionZ[index] = Z;
        }
      }
    }

    // Shade only the frontmost slice at each pixel, not the occluded intersections.
    for (let y = 0, index = 0; y < width; y++) {
      for (let x = 0; x < width; x++, index++) {
        const slice = surface[index];
        if (slice === 255) continue;
        const { t, by, cx, cy, vx, vy, vz, occ, thickness, wave } =
          shading[slice];
        const X = (x - cx) / projection;
        const Y = (y - cy) / projection;
        const Z = intersectionZ[index];
        const g = X * vx + Y * vy;
        const offset = g + Z * vz;
        const side = abs(offset / thickness);
        let a = X - offset * vx,
          e = Y - offset * vy,
          c = Z - offset * vz;
        const length = sqrt(a * a + e * e + c * c);
        a /= length;
        e /= length;
        c /= length;
        const light = clamp(
          0.48 - 0.19 * a - 0.32 * e + 0.18 * c + wave - 0.11 * by,
        );
        const spec =
          Math.pow(clamp(-a * 0.34 - e * 0.52 + c * 0.785), 16) +
          0.42 * Math.pow(clamp(a * 0.56 + e * 0.6 + c * 0.56), 22);
        const bright =
          clamp(
            0.04 +
              light * 0.66 +
              spec * 0.24 -
              0.4 * side ** 0.7 +
              0.09 * cos(20 * c + 3 * t),
          ) * occ;
        const color = bright * 5.99,
          j = Math.floor(color),
          weight = color - j;
        const rim = clamp(0.5 - side) * 0.6,
          pixel = index * 4;
        for (let channel = 0; channel < 3; channel++) {
          pixels[pixel + channel] = min(
            255,
            Math.round(
              (1 - weight) * palette[j][channel] +
                weight * palette[j + 1][channel] +
                rim * (channel === 0 ? 28 : 19),
            ),
          );
        }
        pixels[pixel + 3] = 255;
      }
    }
    return pixels;
  };
}

export function renderKnot(
  mode: KnotMode,
  size: number,
  phase: number,
): Uint8ClampedArray {
  return createKnotRasterizer(size)(mode, phase);
}
