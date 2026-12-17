// Матрицы 4x4 для однородных координат и базовые аффинные преобразования.

export const EPS = 1e-9;

// Единичная матрица 4x4.
export function identity() {
  return [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
}

// Произведение двух матриц 4x4: результат = a · b.
export function multiply(a, b) {
  const result = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) {
        sum += a[row][k] * b[k][col];
      }
      result[row][col] = sum;
    }
  }
  return result;
}

// Последовательное произведение матриц слева направо; без аргументов — единичная.
export function multiplyMany(...matrices) {
  let result = identity();
  for (const matrix of matrices) {
    result = multiply(result, matrix);
  }
  return result;
}

// Матрица переноса на вектор (tx, ty, tz).
export function translation(tx, ty, tz) {
  return [
    [1, 0, 0, tx],
    [0, 1, 0, ty],
    [0, 0, 1, tz],
    [0, 0, 0, 1],
  ];
}

// Матрица масштабирования по осям.
export function scaling(sx, sy, sz) {
  return [
    [sx, 0, 0, 0],
    [0, sy, 0, 0],
    [0, 0, sz, 0],
    [0, 0, 0, 1],
  ];
}

// Нормировка трехмерного вектора; нулевой вектор недопустим.
export function normalizeVector(v) {
  const [x, y, z] = v;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    throw new RangeError('Вектор должен состоять из конечных чисел');
  }
  const length = Math.hypot(x, y, z);
  if (length <= EPS) {
    throw new RangeError('Вектор не может быть нулевым');
  }
  return [x / length, y / length, z / length];
}

// Перевод градусов в радианы.
export function degreesToRadians(deg) {
  return (deg * Math.PI) / 180;
}

// Матрица поворота вокруг оси, проходящей через начало координат (формула Родрига).
export function rotationAxis(axis, angleRad) {
  const [nx, ny, nz] = (() => {
    const [ax, ay, az] = axis;
    if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az)) {
      throw new RangeError('Ось вращения должна состоять из конечных чисел');
    }
    if (Math.hypot(ax, ay, az) <= EPS) {
      throw new RangeError('Ось вращения не может быть нулевой');
    }
    return normalizeVector(axis);
  })();
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const t = 1 - c;
  const skew = [
    [0, -nz, ny],
    [nz, 0, -nx],
    [-ny, nx, 0],
  ];
  const n = [nx, ny, nz];
  const r = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < 3; i += 1) {
    for (let j = 0; j < 3; j += 1) {
      const value = (i === j ? c : 0) + t * n[i] * n[j] + s * skew[i][j];
      r[i][j] = value;
    }
  }
  return [
    [r[0][0], r[0][1], r[0][2], 0],
    [r[1][0], r[1][1], r[1][2], 0],
    [r[2][0], r[2][1], r[2][2], 0],
    [0, 0, 0, 1],
  ];
}

// Поворот вокруг произвольной оси, проходящей через точку point: T(point) · R · T(-point).
export function rotationAroundAxis(point, axis, angleRad) {
  const [px, py, pz] = point;
  if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
    throw new RangeError('Точка оси должна состоять из конечных чисел');
  }
  return multiplyMany(
    translation(px, py, pz),
    rotationAxis(axis, angleRad),
    translation(-px, -py, -pz)
  );
}

// Преобразование точки [x, y, z] матрицей 4x4.
export function transformPoint(m, p) {
  const [x, y, z] = p;
  const rx = m[0][0] * x + m[0][1] * y + m[0][2] * z + m[0][3];
  const ry = m[1][0] * x + m[1][1] * y + m[1][2] * z + m[1][3];
  const rz = m[2][0] * x + m[2][1] * y + m[2][2] * z + m[2][3];
  const w = m[3][0] * x + m[3][1] * y + m[3][2] * z + m[3][3];
  if (Math.abs(w - 1) > EPS && Math.abs(w) > EPS) {
    return [rx / w, ry / w, rz / w];
  }
  return [rx, ry, rz];
}

// Преобразование массива точек.
export function transformPoints(m, points) {
  return points.map((point) => transformPoint(m, point));
}

// Сборка итогового преобразования T · R_точка · S и промежуточных матриц.
export function buildTransform({
  scale = [1, 1, 1],
  translation: translationVec = [0, 0, 0],
  axis = [1, 0, 0],
  point = [0, 0, 0],
  angleDeg = 0,
} = {}) {
  const angleRad = degreesToRadians(angleDeg);
  const scaleMatrix = scaling(scale[0], scale[1], scale[2]);
  const axisRotationMatrix = rotationAxis(axis, angleRad);
  const rotationMatrix = rotationAroundAxis(point, axis, angleRad);
  const translationMatrix = translation(translationVec[0], translationVec[1], translationVec[2]);
  const final = multiplyMany(translationMatrix, rotationMatrix, scaleMatrix);
  return {
    scaleMatrix,
    axisRotationMatrix,
    rotationMatrix,
    translationMatrix,
    final,
  };
}

// Проверка, является ли матрица единичной с заданной точностью.
export function isIdentity(m, eps = EPS) {
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      const expected = row === col ? 1 : 0;
      if (Math.abs(m[row][col] - expected) > eps) return false;
    }
  }
  return true;
}
