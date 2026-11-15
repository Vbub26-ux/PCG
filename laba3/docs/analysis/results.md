# Анализ фильтров и гистограмм — laba3

Сгенерировано: `2026-11-15T15:33:32.261Z`. Все значения получены одним прогоном на Node v24.20.0; время — `performance.now()`, без прогрева.

Метрики: `σ` — стандартное отклонение яркости (глобальный контраст), `H` — энтропия гистограммы яркости (0–8 бит), `резкость` — дисперсия лапласиана яркости, `локальный контраст` — среднее σ в блоках 16×16, `клип` — доля RGB-каналов со значением 0 или 255.

## 1. Базовые тестовые изображения

| Файл | Тег | Размер | μ | σ | min / max | H | Резкость | Локальный контраст |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `detail-sharp.png` | эталон | 900×600 | 146.81 | 58.25 | 0 / 255 | 7.255 | 2831.7 | 24.04 |
| `detail-blurred.png` | размытие | 900×600 | 146.83 | 48.80 | 11 / 255 | 7.474 | 86.2 | 13.30 |
| `detail-noisy.png` | шум | 900×600 | 145.64 | 59.10 | 0 / 255 | 7.776 | 8835.5 | 32.61 |
| `detail-lowcontrast.png` | низкий контраст | 900×600 | 135.24 | 18.70 | 88 / 170 | 5.836 | 292.1 | 7.73 |
| `detail-dark.png` | тень | 900×600 | 52.28 | 38.67 | 0 / 140 | 6.528 | 1323.2 | 15.22 |
| `detail-overexposed.png` | пересвет | 900×600 | 202.12 | 33.39 | 115 / 255 | 6.177 | 949.5 | 13.81 |
| `detail-mixed.png` | смешанное | 900×600 | 135.72 | 17.79 | 67 / 204 | 6.191 | 1759.0 | 11.09 |
| `gradient-narrow.png` | градиент | 900×600 | 124.48 | 11.74 | 105 / 150 | 5.153 | 20.7 | 1.57 |
| `text-lowcontrast.png` | текст | 900×600 | 195.11 | 10.83 | 109 / 219 | 1.639 | 413.9 | 5.23 |

## 2. Усиление резкости

Параметры: `unsharpMask` — σ=1.4, radius=4, amount=1.2, threshold=0, lumaOnly; `laplacianSharpen` — 4 соседа, strength=1; `highBoost` — σ=1.4, radius=4, amount=2; `sharpen3x3` — strength=1; `highPass` — σ=1.4, radius=4, amplify=1.5.

Жирным со ★ отмечен лучший метод усиления по относительному приросту резкости среди `unsharpMask`, `laplacianSharpen`, `highBoost`, `sharpen3x3`; `highPass` — визуализация высоких частот и в выборе лучшего не участвует.

| Изображение | Метод | σ: до → после (Δ) | Резкость: до → после (Δ) | t, мс |
| --- | --- | ---: | ---: | ---: |
| `detail-sharp.png` | unsharpMask | 58.25 → 64.41 (+6.17) | 2831.7 → 7034.3 (+4202.6) | 185.1 |
| `detail-sharp.png` | **laplacianSharpen ★** | 58.25 → 58.58 (+0.34) | 2831.7 → 21060.6 (+18229.0) | 66.4 |
| `detail-sharp.png` | highBoost | 58.25 → 67.02 (+8.77) | 2831.7 → 9440.2 (+6608.5) | 192.0 |
| `detail-sharp.png` | sharpen3x3 | 58.25 → 66.55 (+8.30) | 2831.7 → 14625.7 (+11794.0) | 48.1 |
| `detail-sharp.png` | highPass | 58.25 → 27.88 (-30.36) | 2831.7 → 4930.7 (+2099.1) | 187.6 |
| `detail-blurred.png` | unsharpMask | 48.80 → 49.86 (+1.06) | 86.2 → 398.7 (+312.5) | 205.0 |
| `detail-blurred.png` | laplacianSharpen | 48.80 → 48.48 (-0.32) | 86.2 → 1892.5 (+1806.3) | 68.2 |
| `detail-blurred.png` | highBoost | 48.80 → 50.65 (+1.85) | 86.2 → 732.0 (+645.8) | 208.3 |
| `detail-blurred.png` | **sharpen3x3 ★** | 48.80 → 50.59 (+1.79) | 86.2 → 3651.7 (+3565.5) | 54.9 |
| `detail-blurred.png` | highPass | 48.80 → 4.12 (-44.68) | 86.2 → 184.4 (+98.2) | 199.9 |
| `detail-noisy.png` | unsharpMask | 59.10 → 68.74 (+9.64) | 8835.5 → 27444.3 (+18608.8) | 205.9 |
| `detail-noisy.png` | laplacianSharpen | 59.10 → 71.73 (+12.62) | 8835.5 → 106044.9 (+97209.4) | 72.8 |
| `detail-noisy.png` | highBoost | 59.10 → 74.06 (+14.96) | 8835.5 → 42743.1 (+33907.6) | 209.9 |
| `detail-noisy.png` | **sharpen3x3 ★** | 59.10 → 85.21 (+26.10) | 8835.5 → 139201.6 (+130366.1) | 62.0 |
| `detail-noisy.png` | highPass | 59.10 → 35.19 (-23.91) | 8835.5 → 16245.5 (+7410.0) | 201.1 |
| `detail-lowcontrast.png` | unsharpMask | 18.70 → 23.32 (+4.62) | 292.1 → 1310.2 (+1018.0) | 185.7 |
| `detail-lowcontrast.png` | laplacianSharpen | 18.70 → 19.88 (+1.18) | 292.1 → 2715.8 (+2423.7) | 67.1 |
| `detail-lowcontrast.png` | highBoost | 18.70 → 27.17 (+8.47) | 292.1 → 2396.6 (+2104.5) | 188.3 |
| `detail-lowcontrast.png` | **sharpen3x3 ★** | 18.70 → 29.46 (+10.75) | 292.1 → 6462.7 (+6170.6) | 48.4 |
| `detail-lowcontrast.png` | highPass | 18.70 → 9.49 (-9.21) | 292.1 → 575.4 (+283.3) | 186.9 |
| `detail-dark.png` | unsharpMask | 38.67 → 45.49 (+6.82) | 1323.2 → 5008.0 (+3684.8) | 184.6 |
| `detail-dark.png` | laplacianSharpen | 38.67 → 40.26 (+1.58) | 1323.2 → 11741.5 (+10418.3) | 68.5 |
| `detail-dark.png` | highBoost | 38.67 → 50.42 (+11.75) | 1323.2 → 7869.0 (+6545.8) | 216.6 |
| `detail-dark.png` | **sharpen3x3 ★** | 38.67 → 51.05 (+12.38) | 1323.2 → 16011.3 (+14688.2) | 49.6 |
| `detail-dark.png` | highPass | 38.67 → 19.40 (-19.27) | 1323.2 → 2643.6 (+1320.4) | 213.1 |
| `detail-overexposed.png` | unsharpMask | 33.39 → 38.29 (+4.90) | 949.5 → 3188.8 (+2239.4) | 167.1 |
| `detail-overexposed.png` | laplacianSharpen | 33.39 → 33.95 (+0.56) | 949.5 → 7277.9 (+6328.4) | 56.7 |
| `detail-overexposed.png` | highBoost | 33.39 → 42.31 (+8.92) | 949.5 → 5240.4 (+4290.9) | 164.3 |
| `detail-overexposed.png` | **sharpen3x3 ★** | 33.39 → 43.97 (+10.58) | 949.5 → 9430.6 (+8481.2) | 51.2 |
| `detail-overexposed.png` | highPass | 33.39 → 16.77 (-16.62) | 949.5 → 1886.8 (+937.3) | 162.5 |
| `detail-mixed.png` | unsharpMask | 17.79 → 25.23 (+7.44) | 1759.0 → 8458.5 (+6699.5) | 181.6 |
| `detail-mixed.png` | laplacianSharpen | 17.79 → 36.80 (+19.01) | 1759.0 → 41297.5 (+39538.5) | 63.5 |
| `detail-mixed.png` | highBoost | 17.79 → 31.22 (+13.43) | 1759.0 → 15699.8 (+13940.8) | 181.7 |
| `detail-mixed.png` | **sharpen3x3 ★** | 17.79 → 51.78 (+33.99) | 1759.0 → 77536.9 (+75777.9) | 57.5 |
| `detail-mixed.png` | highPass | 17.79 → 13.27 (-4.52) | 1759.0 → 3914.7 (+2155.7) | 178.2 |
| `gradient-narrow.png` | unsharpMask | 11.74 → 12.28 (+0.54) | 20.7 → 95.5 (+74.8) | 170.1 |
| `gradient-narrow.png` | laplacianSharpen | 11.74 → 11.94 (+0.20) | 20.7 → 263.4 (+242.7) | 67.9 |
| `gradient-narrow.png` | highBoost | 11.74 → 12.78 (+1.04) | 20.7 → 176.8 (+156.1) | 169.4 |
| `gradient-narrow.png` | **sharpen3x3 ★** | 11.74 → 13.22 (+1.48) | 20.7 → 593.0 (+572.3) | 54.9 |
| `gradient-narrow.png` | highPass | 11.74 → 2.41 (-9.33) | 20.7 → 43.3 (+22.7) | 167.2 |
| `text-lowcontrast.png` | unsharpMask | 10.83 → 17.23 (+6.40) | 413.9 → 1932.5 (+1518.6) | 156.9 |
| `text-lowcontrast.png` | laplacianSharpen | 10.83 → 15.54 (+4.71) | 413.9 → 3635.1 (+3221.3) | 51.8 |
| `text-lowcontrast.png` | highBoost | 10.83 → 21.79 (+10.96) | 413.9 → 3476.1 (+3062.2) | 154.2 |
| `text-lowcontrast.png` | **sharpen3x3 ★** | 10.83 → 26.15 (+15.31) | 413.9 → 8128.6 (+7714.7) | 49.6 |
| `text-lowcontrast.png` | highPass | 10.83 → 9.60 (-1.23) | 413.9 → 879.4 (+465.5) | 153.6 |

## 3. Контраст и гистограммы

Жирным со ★ отмечен наибольший прирост σ среди `linearContrast`, `autoLinearContrast`, `equalizeHistogram RGB`, `equalizeHistogram HSV` и `CLAHE`; `equalizeHistogram gray` показан для полноты.

| Изображение | Метод | σ: до → после (Δ) | p1 / p99 после | H: до → после (Δ) | Клип, % | t, мс |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `detail-sharp.png` | linearContrast p1/p99 | 58.25 → 62.99 (+4.75) | 3 / 255 | 7.255 → 7.330 (+0.075) | 2.95 | 11.5 |
| `detail-sharp.png` | autoLinearContrast 0.5% | 58.25 → 61.43 (+3.19) | 5 / 254 | 7.255 → 7.309 (+0.054) | 1.85 | 9.4 |
| `detail-sharp.png` | equalizeHistogram RGB | 58.25 → 69.26 (+11.01) | 3 / 253 | 7.255 → 7.416 (+0.162) | 1.60 | 9.2 |
| `detail-sharp.png` | **equalizeHistogram HSV ★** | 58.25 → 71.81 (+13.56) | 2 / 254 | 7.255 → 7.283 (+0.028) | 1.67 | 41.7 |
| `detail-sharp.png` | equalizeHistogram gray | 58.25 → 73.78 (+15.54) | 3 / 254 | 7.255 → 7.002 (-0.253) | 0.70 | 10.9 |
| `detail-sharp.png` | CLAHE HSV 8×8 | 58.25 → 68.80 (+10.56) | 9 / 254 | 7.255 → 7.795 (+0.540) | 1.49 | 65.2 |
| `detail-blurred.png` | linearContrast p1/p99 | 48.80 → 64.31 (+15.51) | 9 / 254 | 7.474 → 7.806 (+0.332) | 6.03 | 17.9 |
| `detail-blurred.png` | autoLinearContrast 0.5% | 48.80 → 55.65 (+6.85) | 33 / 250 | 7.474 → 7.654 (+0.180) | 1.20 | 7.7 |
| `detail-blurred.png` | **equalizeHistogram RGB ★** | 48.80 → 68.10 (+19.30) | 17 / 252 | 7.474 → 7.887 (+0.414) | 0.73 | 7.0 |
| `detail-blurred.png` | equalizeHistogram HSV | 48.80 → 67.46 (+18.66) | 2 / 247 | 7.474 → 7.828 (+0.354) | 0.71 | 45.6 |
| `detail-blurred.png` | equalizeHistogram gray | 48.80 → 73.54 (+24.74) | 3 / 253 | 7.474 → 7.347 (-0.127) | 0.44 | 14.9 |
| `detail-blurred.png` | CLAHE HSV 8×8 | 48.80 → 62.34 (+13.55) | 10 / 247 | 7.474 → 7.857 (+0.384) | 0.55 | 77.7 |
| `detail-noisy.png` | linearContrast p1/p99 | 59.10 → 63.50 (+4.39) | 7 / 254 | 7.776 → 7.858 (+0.083) | 6.74 | 19.7 |
| `detail-noisy.png` | autoLinearContrast 0.5% | 59.10 → 59.10 (+0.00) | 19 / 254 | 7.776 → 7.776 (+0.000) | 7.58 | 7.3 |
| `detail-noisy.png` | equalizeHistogram RGB | 59.10 → 67.97 (+8.87) | 6 / 251 | 7.776 → 7.943 (+0.167) | 7.74 | 6.3 |
| `detail-noisy.png` | **equalizeHistogram HSV ★** | 59.10 → 71.99 (+12.89) | 1 / 254 | 7.776 → 7.870 (+0.094) | 7.95 | 50.6 |
| `detail-noisy.png` | equalizeHistogram gray | 59.10 → 73.80 (+14.70) | 2 / 253 | 7.776 → 7.598 (-0.178) | 1.28 | 15.1 |
| `detail-noisy.png` | CLAHE HSV 8×8 | 59.10 → 67.84 (+8.73) | 7 / 254 | 7.776 → 7.914 (+0.138) | 7.61 | 86.8 |
| `detail-lowcontrast.png` | linearContrast p1/p99 | 18.70 → 62.67 (+43.97) | 1 / 254 | 5.836 → 7.110 (+1.273) | 1.95 | 10.6 |
| `detail-lowcontrast.png` | autoLinearContrast 0.5% | 18.70 → 61.34 (+42.64) | 5 / 254 | 5.836 → 7.124 (+1.288) | 2.63 | 9.9 |
| `detail-lowcontrast.png` | equalizeHistogram RGB | 18.70 → 69.56 (+50.85) | 4 / 253 | 5.836 → 7.140 (+1.304) | 2.33 | 9.1 |
| `detail-lowcontrast.png` | **equalizeHistogram HSV ★** | 18.70 → 72.41 (+53.71) | 3 / 255 | 5.836 → 7.007 (+1.170) | 2.27 | 30.3 |
| `detail-lowcontrast.png` | equalizeHistogram gray | 18.70 → 73.85 (+55.15) | 3 / 255 | 5.836 → 5.795 (-0.042) | 1.60 | 9.9 |
| `detail-lowcontrast.png` | CLAHE HSV 8×8 | 18.70 → 67.72 (+49.01) | 13 / 255 | 5.836 → 7.776 (+1.940) | 2.15 | 83.3 |
| `detail-dark.png` | linearContrast p1/p99 | 38.67 → 70.97 (+32.30) | 0 / 255 | 6.528 → 7.161 (+0.633) | 2.20 | 10.6 |
| `detail-dark.png` | autoLinearContrast 0.5% | 38.67 → 70.51 (+31.84) | 0 / 253 | 6.528 → 7.169 (+0.641) | 2.83 | 9.7 |
| `detail-dark.png` | equalizeHistogram RGB | 38.67 → 69.58 (+30.91) | 1 / 252 | 6.528 → 7.334 (+0.805) | 2.83 | 8.9 |
| `detail-dark.png` | equalizeHistogram HSV | 38.67 → 70.97 (+32.30) | 0 / 253 | 6.528 → 7.081 (+0.552) | 2.83 | 31.1 |
| `detail-dark.png` | equalizeHistogram gray | 38.67 → 74.02 (+35.34) | 0 / 254 | 6.528 → 6.409 (-0.120) | 1.53 | 10.1 |
| `detail-dark.png` | **CLAHE HSV 8×8 ★** | 38.67 → 71.59 (+32.92) | 1 / 253 | 6.528 → 7.616 (+1.088) | 3.09 | 51.7 |
| `detail-overexposed.png` | linearContrast p1/p99 | 33.39 → 65.88 (+32.49) | 2 / 255 | 6.177 → 6.840 (+0.662) | 13.77 | 10.6 |
| `detail-overexposed.png` | autoLinearContrast 0.5% | 33.39 → 64.57 (+31.18) | 5 / 255 | 6.177 → 6.843 (+0.666) | 16.83 | 9.7 |
| `detail-overexposed.png` | equalizeHistogram RGB | 33.39 → 73.30 (+39.91) | 3 / 255 | 6.177 → 6.806 (+0.629) | 16.54 | 9.1 |
| `detail-overexposed.png` | **equalizeHistogram HSV ★** | 33.39 → 79.77 (+46.38) | 3 / 255 | 6.177 → 6.657 (+0.480) | 16.47 | 30.2 |
| `detail-overexposed.png` | equalizeHistogram gray | 33.39 → 76.68 (+43.29) | 3 / 255 | 6.177 → 6.081 (-0.096) | 13.38 | 10.0 |
| `detail-overexposed.png` | CLAHE HSV 8×8 | 33.39 → 71.07 (+37.68) | 15 / 255 | 6.177 → 7.309 (+1.132) | 16.34 | 55.0 |
| `detail-mixed.png` | linearContrast p1/p99 | 17.79 → 56.33 (+38.54) | 6 / 248 | 6.191 → 7.805 (+1.614) | 1.71 | 19.0 |
| `detail-mixed.png` | autoLinearContrast 0.5% | 17.79 → 42.10 (+24.32) | 37 / 224 | 6.191 → 7.430 (+1.239) | 1.08 | 6.7 |
| `detail-mixed.png` | equalizeHistogram RGB | 17.79 → 60.72 (+42.94) | 17 / 243 | 6.191 → 7.859 (+1.668) | 0.39 | 6.1 |
| `detail-mixed.png` | **equalizeHistogram HSV ★** | 17.79 → 65.03 (+47.24) | 3 / 234 | 6.191 → 7.885 (+1.695) | 0.26 | 54.6 |
| `detail-mixed.png` | equalizeHistogram gray | 17.79 → 73.53 (+55.75) | 3 / 253 | 6.191 → 6.131 (-0.059) | 0.39 | 15.2 |
| `detail-mixed.png` | CLAHE HSV 8×8 | 17.79 → 43.00 (+25.22) | 20 / 205 | 6.191 → 7.454 (+1.263) | 0.01 | 72.5 |
| `gradient-narrow.png` | **linearContrast p1/p99 ★** | 11.74 → 74.49 (+62.75) | 0 / 255 | 5.153 → 7.673 (+2.520) | 1.96 | 18.0 |
| `gradient-narrow.png` | autoLinearContrast 0.5% | 11.74 → 69.44 (+57.70) | 4 / 244 | 5.153 → 7.625 (+2.472) | 1.48 | 7.9 |
| `gradient-narrow.png` | equalizeHistogram RGB | 11.74 → 71.88 (+60.14) | 3 / 253 | 5.153 → 7.817 (+2.663) | 0.65 | 7.4 |
| `gradient-narrow.png` | equalizeHistogram HSV | 11.74 → 71.38 (+59.64) | 3 / 252 | 5.153 → 6.377 (+1.223) | 0.68 | 48.8 |
| `gradient-narrow.png` | equalizeHistogram gray | 11.74 → 71.72 (+59.98) | 4 / 253 | 5.153 → 5.153 (+0.000) | 0.54 | 14.7 |
| `gradient-narrow.png` | CLAHE HSV 8×8 | 11.74 → 60.09 (+48.36) | 15 / 238 | 5.153 → 7.779 (+2.625) | 0.58 | 62.6 |
| `text-lowcontrast.png` | linearContrast p1/p99 | 10.83 → 38.48 (+27.65) | 0 / 254 | 1.639 → 1.574 (-0.065) | 1.54 | 8.1 |
| `text-lowcontrast.png` | autoLinearContrast 0.5% | 10.83 → 34.69 (+23.86) | 26 / 248 | 1.639 → 1.605 (-0.033) | 1.08 | 9.6 |
| `text-lowcontrast.png` | **equalizeHistogram RGB ★** | 10.83 → 80.08 (+69.24) | 3 / 253 | 1.639 → 1.501 (-0.138) | 0.39 | 9.3 |
| `text-lowcontrast.png` | equalizeHistogram HSV | 10.83 → 80.08 (+69.24) | 3 / 253 | 1.639 → 1.501 (-0.138) | 0.32 | 26.1 |
| `text-lowcontrast.png` | equalizeHistogram gray | 10.83 → 80.08 (+69.24) | 3 / 253 | 1.639 → 1.501 (-0.138) | 0.39 | 9.3 |
| `text-lowcontrast.png` | CLAHE HSV 8×8 | 10.83 → 44.88 (+34.05) | 27 / 255 | 1.639 → 6.164 (+4.525) | 7.77 | 31.9 |

## 4. Ключевые наблюдения

- Линейное растяжение на `detail-lowcontrast.png` расширяет узкую гистограмму: σ 18.70 → 61.34 (3.28×), H 5.84 → 7.12. При p1/p99-границах получаем p1/p99 = 1/254 и клип 2.0%; у autoLinearContrast (0.5%) клип 2.6% — края отсекаются, зато диапазон используется полностью.
- Эквализация HSV выравнивает гистограмму: на `detail-lowcontrast.png` H 5.84 → 7.01, σ 18.70 → 72.41. Это агрессивный глобальный вариант: он заполняет пустые уровни, но вместе с деталями поднимает и шум.
- Цветовой баланс на `detail-lowcontrast.png`: разброс средних RGB до 10.77, после equalize RGB 0.65, после equalize HSV 9.83; насыщенность 0.159 → 0.409 для RGB и 0.158 для HSV. RGB-эквализация обрабатывает каналы независимо и сдвигает баланс, HSV меняет только V и сохраняет оттенок.
- CLAHE (8×8, clip=2) на `detail-dark.png` поднимает локальный контраст с 15.22 до 30.19 и резкость с 1323.2 до 4568.0; глобальные σ 38.67 → 71.59, H 6.53 → 7.62. Усиление идёт прежде всего по локальной составляющей.
- На `detail-overexposed.png` CLAHE даёт локальный контраст 13.81 → 31.71 и резкость 949.5 → 3884.1; на `detail-mixed.png` — 11.09 → 33.40 и 1759.0 → 17013.5, при p1/p99 = 20/205 (у equalize HSV — 3/234). Края не растягиваются принудительно, адаптация остаётся локальной.
- unsharpMask на `detail-blurred.png` повышает резкость 86.2 → 398.7 (4.62×), σ 48.80 → 49.86. Умеренный amount=1.2 восстанавливает микроконтраст, не разгоняя σ так сильно, как highBoost.
- laplacianSharpen на `detail-blurred.png` даёт резкость 86.2 → 1892.5 при σ 48.48 (у unsharpMask резкость 398.7, σ 49.86); на шумном `detail-noisy.png` лапласиан резче, но σ 71.73 против 68.74 и клип 18.9% против 15.5% — шум и ореолы усиливаются заметнее.
- highBoost (amount=2) на `detail-blurred.png` усиливает сильнее: резкость 86.2 → 732.0 против 398.7 у unsharpMask, σ 50.65 против 49.86. Это вариант для сильного размытия, но с большим риском ореолов и шума.
- На `detail-noisy.png` unsharp с threshold=0 даёт резкость 8835.5 → 27444.3, σ 59.10 → 68.74, клип 15.5%; с threshold=12 — резкость 25797.7 (−6.0%), σ 68.14, клип 15.5%. Порог отсекает слабые перепады, но при сильном шуме выигрыш умеренный.
- Sobel различает резкость по абсолютной магнитуде: средний |∇| на `detail-sharp.png` 71.57 против 30.53 на `detail-blurred.png`, strong edge ratio (|∇|>128) 0.147 против 0.041. Карта направлений пригодна как диагностическая метрика, а не как фильтр улучшения.

## 5. Гистограммы яркости

### lowcontrast-linear

![lowcontrast-linear.svg](lowcontrast-linear.svg)

### lowcontrast-equalize-hsv

![lowcontrast-equalize-hsv.svg](lowcontrast-equalize-hsv.svg)

### lowcontrast-clahe

![lowcontrast-clahe.svg](lowcontrast-clahe.svg)

### dark-equalize-hsv

![dark-equalize-hsv.svg](dark-equalize-hsv.svg)

### dark-clahe

![dark-clahe.svg](dark-clahe.svg)

### blurred-unsharp

![blurred-unsharp.svg](blurred-unsharp.svg)

### blurred-laplacian

![blurred-laplacian.svg](blurred-laplacian.svg)

### gradient-linear

![gradient-linear.svg](gradient-linear.svg)

### gradient-equalize-hsv

![gradient-equalize-hsv.svg](gradient-equalize-hsv.svg)

### mixed-clahe

![mixed-clahe.svg](mixed-clahe.svg)

### noisy-unsharp

![noisy-unsharp.svg](noisy-unsharp.svg)

## 6. Sobel

| Изображение | t, мс | Средний \|∇\| | σ \|∇\| | Strong edge ratio (\|∇\|>128) | Покрытие направлений | H направлений, бит | Когерентность |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `detail-sharp.png` | 137.0 | 71.57 | 167.17 | 0.147 | 1.000 | 4.710 | 0.043 |
| `detail-blurred.png` | 205.0 | 30.53 | 39.82 | 0.041 | 1.000 | 5.080 | 0.035 |
| `detail-noisy.png` | 210.7 | 122.65 | 151.49 | 0.226 | 1.000 | 5.162 | 0.001 |
| `detail-lowcontrast.png` | 182.6 | 23.01 | 53.75 | 0.063 | 1.000 | 4.686 | 0.045 |
| `detail-dark.png` | 181.3 | 44.88 | 109.14 | 0.104 | 1.000 | 4.680 | 0.066 |
| `detail-overexposed.png` | 180.2 | 40.56 | 94.45 | 0.103 | 1.000 | 4.715 | 0.050 |
| `detail-mixed.png` | 209.2 | 43.80 | 23.95 | 0.004 | 1.000 | 5.169 | 0.002 |
| `gradient-narrow.png` | 210.5 | 5.13 | 14.12 | 0.004 | 1.000 | 4.964 | 0.139 |
| `text-lowcontrast.png` | 163.7 | 15.64 | 48.64 | 0.049 | 1.000 | 4.705 | 0.042 |

