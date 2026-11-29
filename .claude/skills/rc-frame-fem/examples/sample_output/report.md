# Sample 3-storey house (from photo) — preliminary FE analysis & RC design

- Code: **EC2**, concrete C30/37, steel B500B
- Gravity loads: **on**; lateral: **seismic** (x, y)
- Lateral parameters: Cs=0.0981, W_total=4.05e+03, V_base=397
- Seismic weight per level [kN]: L1=1469, L2=1462, L3=1120
- EX storey forces [kN]: L1=78.7, L2=149.5, L3=169.0
- EY storey forces [kN]: L1=78.7, L2=149.5, L3=169.0

## Assumptions taken from the photo

- Scale from door height 2.10 m and storey height ~3.3 m (ground) / 3.0 m (upper)
- 4 column lines along the long facade, 3 along the gable; bay widths read from window rhythm
- Flat roof with parapet, two-way RC slabs on all panels
- Brick infill treated as line load 8 kN/m on perimeter beams (no stiffness)

## Load combinations (ULS)

- `ULS_G` = 1.35·G + 1.5·Q
- `ULS_EX+` = 1·EX + 1·G + 0.3·Q
- `ULS_EX-` = -1·EX + 1·G + 0.3·Q
- `ULS_EY+` = 1·EY + 1·G + 0.3·Q
- `ULS_EY-` = -1·EY + 1·G + 0.3·Q

## Storey drift (SLS)

| combo | level | ux [mm] | uy [mm] | drift |
|---|---|---|---|---|
| SLS_EX+ | 1 | 3.3 | 0.0 | 1/993 |
| SLS_EX+ | 2 | 6.6 | 0.1 | 1/913 |
| SLS_EX+ | 3 | 8.6 | 0.2 | 1/1541 |
| SLS_EX- | 1 | -3.3 | 0.0 | 1/1000 |
| SLS_EX- | 2 | -6.6 | 0.1 | 1/923 |
| SLS_EX- | 3 | -8.5 | 0.2 | 1/1573 |
| SLS_EY+ | 1 | 0.0 | 3.2 | 1/1020 |
| SLS_EY+ | 2 | 0.0 | 6.4 | 1/958 |
| SLS_EY+ | 3 | 0.0 | 8.2 | 1/1605 |
| SLS_EY- | 1 | 0.0 | -3.2 | 1/1046 |
| SLS_EY- | 2 | 0.0 | -6.2 | 1/995 |
| SLS_EY- | 3 | 0.0 | -7.9 | 1/1743 |

## Columns

| member | mark | b×h [mm] | N_max [kN] | bars | ρ % | ties | util | notes |
|---|---|---|---|---|---|---|---|---|
| C0_0_1 | KZ1 | 400×400 | 373.6 | 8Ø16 | 1.01 | Ø8@125/250 | 0.516 | slenderness lambda=29 > 25: second-order effects not included |
| C1_0_1 | KZ1 | 400×400 | 590.4 | 8Ø16 | 1.01 | Ø8@125/250 | 0.508 | slenderness lambda=29 > 25: second-order effects not included |
| C2_0_1 | KZ1 | 400×400 | 558.1 | 8Ø16 | 1.01 | Ø8@125/250 | 0.534 | slenderness lambda=29 > 25: second-order effects not included |
| C3_0_1 | KZ1 | 400×400 | 345.6 | 8Ø16 | 1.01 | Ø8@125/250 | 0.52 | slenderness lambda=29 > 25: second-order effects not included |
| C0_1_1 | KZ1 | 400×400 | 564.4 | 8Ø16 | 1.01 | Ø8@125/250 | 0.53 | slenderness lambda=29 > 25: second-order effects not included |
| C1_1_1 | KZ1 | 400×400 | 852.8 | 8Ø16 | 1.01 | Ø8@125/250 | 0.452 | slenderness lambda=29 > 25: second-order effects not included |
| C2_1_1 | KZ1 | 400×400 | 807.8 | 8Ø16 | 1.01 | Ø8@125/250 | 0.46 | slenderness lambda=29 > 25: second-order effects not included |
| C3_1_1 | KZ1 | 400×400 | 525.8 | 8Ø16 | 1.01 | Ø8@125/250 | 0.518 | slenderness lambda=29 > 25: second-order effects not included |
| C0_2_1 | KZ1 | 400×400 | 317.5 | 8Ø16 | 1.01 | Ø8@125/250 | 0.515 | slenderness lambda=29 > 25: second-order effects not included |
| C1_2_1 | KZ1 | 400×400 | 506.9 | 8Ø16 | 1.01 | Ø8@125/250 | 0.481 | slenderness lambda=29 > 25: second-order effects not included |
| C2_2_1 | KZ1 | 400×400 | 478.8 | 8Ø16 | 1.01 | Ø8@125/250 | 0.507 | slenderness lambda=29 > 25: second-order effects not included |
| C3_2_1 | KZ1 | 400×400 | 293.6 | 8Ø16 | 1.01 | Ø8@125/250 | 0.503 | slenderness lambda=29 > 25: second-order effects not included |
| C0_0_2 | KZ1 | 400×400 | 231.9 | 8Ø16 | 1.01 | Ø8@125/250 | 0.484 | slenderness lambda=26 > 25: second-order effects not included |
| C1_0_2 | KZ1 | 400×400 | 375.2 | 8Ø16 | 1.01 | Ø8@125/250 | 0.494 | slenderness lambda=26 > 25: second-order effects not included |
| C2_0_2 | KZ1 | 400×400 | 354.6 | 8Ø16 | 1.01 | Ø8@125/250 | 0.532 | slenderness lambda=26 > 25: second-order effects not included |
| C3_0_2 | KZ1 | 400×400 | 214.3 | 8Ø16 | 1.01 | Ø8@125/250 | 0.471 | slenderness lambda=26 > 25: second-order effects not included |
| C0_1_2 | KZ1 | 400×400 | 356.7 | 8Ø16 | 1.01 | Ø8@125/250 | 0.558 | slenderness lambda=26 > 25: second-order effects not included |
| C1_1_2 | KZ1 | 400×400 | 565.3 | 8Ø16 | 1.01 | Ø8@125/250 | 0.446 | slenderness lambda=26 > 25: second-order effects not included |
| C2_1_2 | KZ1 | 400×400 | 535.3 | 8Ø16 | 1.01 | Ø8@125/250 | 0.449 | slenderness lambda=26 > 25: second-order effects not included |
| C3_1_2 | KZ1 | 400×400 | 331.2 | 8Ø16 | 1.01 | Ø8@125/250 | 0.532 | slenderness lambda=26 > 25: second-order effects not included |
| C0_2_2 | KZ1 | 400×400 | 196.9 | 8Ø16 | 1.01 | Ø8@125/250 | 0.467 | slenderness lambda=26 > 25: second-order effects not included |
| C1_2_2 | KZ1 | 400×400 | 320.3 | 8Ø16 | 1.01 | Ø8@125/250 | 0.438 | slenderness lambda=26 > 25: second-order effects not included |
| C2_2_2 | KZ1 | 400×400 | 302.5 | 8Ø16 | 1.01 | Ø8@125/250 | 0.476 | slenderness lambda=26 > 25: second-order effects not included |
| C3_2_2 | KZ1 | 400×400 | 182.0 | 8Ø16 | 1.01 | Ø8@125/250 | 0.443 | slenderness lambda=26 > 25: second-order effects not included |
| C0_0_3 | KZ1 | 400×400 | 89.4 | 8Ø16 | 1.01 | Ø8@125/250 | 0.462 | slenderness lambda=26 > 25: second-order effects not included |
| C1_0_3 | KZ1 | 400×400 | 161.0 | 8Ø16 | 1.01 | Ø8@125/250 | 0.514 | slenderness lambda=26 > 25: second-order effects not included |
| C2_0_3 | KZ1 | 400×400 | 151.8 | 8Ø16 | 1.01 | Ø8@125/250 | 0.54 | slenderness lambda=26 > 25: second-order effects not included |
| C3_0_3 | KZ1 | 400×400 | 82.0 | 8Ø16 | 1.01 | Ø8@125/250 | 0.428 | slenderness lambda=26 > 25: second-order effects not included |
| C0_1_3 | KZ1 | 400×400 | 152.4 | 8Ø16 | 1.01 | Ø8@125/250 | 0.541 | slenderness lambda=26 > 25: second-order effects not included |
| C1_1_3 | KZ1 | 400×400 | 287.9 | 8Ø16 | 1.01 | Ø8@125/250 | 0.379 | slenderness lambda=26 > 25: second-order effects not included |
| C2_1_3 | KZ1 | 400×400 | 272.2 | 8Ø16 | 1.01 | Ø8@125/250 | 0.387 | slenderness lambda=26 > 25: second-order effects not included |
| C3_1_3 | KZ1 | 400×400 | 139.7 | 8Ø16 | 1.01 | Ø8@125/250 | 0.486 | slenderness lambda=26 > 25: second-order effects not included |
| C0_2_3 | KZ1 | 400×400 | 74.4 | 8Ø16 | 1.01 | Ø8@125/250 | 0.404 | slenderness lambda=26 > 25: second-order effects not included |
| C1_2_3 | KZ1 | 400×400 | 132.6 | 8Ø16 | 1.01 | Ø8@125/250 | 0.395 | slenderness lambda=26 > 25: second-order effects not included |
| C2_2_3 | KZ1 | 400×400 | 124.9 | 8Ø16 | 1.01 | Ø8@125/250 | 0.42 | slenderness lambda=26 > 25: second-order effects not included |
| C3_2_3 | KZ1 | 400×400 | 68.4 | 8Ø16 | 1.01 | Ø8@125/250 | 0.371 | slenderness lambda=26 > 25: second-order effects not included |

## Beams

| member | mark | b×h [mm] | M+ / M-i / M-j [kNm] | V [kN] | bottom | top i / j | stirrups | defl | notes |
|---|---|---|---|---|---|---|---|---|---|
| BX0_0_1 | KL13 | 300×500 | 38.7 / 84.1 / 87.1 | 66.4 | 2Ø12 | 3Ø14 / 5Ø12 | Ø8@125/300 | 0.6/18.0 |  |
| BX1_0_1 | KL10 | 300×500 | 27.9 / 79.3 / 77.0 | 60.6 | 2Ø12 | 4Ø12 / 4Ø12 | Ø8@125/300 | 0.5/18.0 |  |
| BX2_0_1 | KL4 | 300×500 | 43.1 / 83.1 / 81.8 | 65.5 | 2Ø14 | 4Ø12 / 4Ø12 | Ø8@125/300 | 0.3/16.0 |  |
| BX0_1_1 | KL12 | 300×500 | 38.8 / 85.8 / 89.0 | 66.6 | 2Ø12 | 5Ø12 / 5Ø12 | Ø8@125/300 | 0.7/18.0 |  |
| BX1_1_1 | KL10 | 300×500 | 34.4 / 81.4 / 78.7 | 63.9 | 2Ø12 | 4Ø12 / 4Ø12 | Ø8@125/300 | 0.6/18.0 |  |
| BX2_1_1 | KL5 | 300×500 | 42.5 / 83.5 / 82.2 | 62.7 | 2Ø14 | 3Ø14 / 4Ø12 | Ø8@125/300 | 0.4/16.0 |  |
| BX0_2_1 | KL13 | 300×500 | 38.8 / 83.8 / 87.0 | 66.3 | 2Ø12 | 3Ø14 / 5Ø12 | Ø8@125/300 | 0.6/18.0 |  |
| BX1_2_1 | KL10 | 300×500 | 27.5 / 79.1 / 76.9 | 60.3 | 2Ø12 | 4Ø12 / 4Ø12 | Ø8@125/300 | 0.5/18.0 |  |
| BX2_2_1 | KL4 | 300×500 | 43.2 / 83.1 / 81.7 | 65.5 | 2Ø14 | 4Ø12 / 4Ø12 | Ø8@125/300 | 0.3/16.0 |  |
| BY0_0_1 | KL22 | 300×550 | 45.3 / 94.1 / 96.0 | 74.2 | 2Ø12 | 3Ø14 / 5Ø12 | Ø8@125/300 | 0.8/20.0 |  |
| BY0_1_1 | KL17 | 300×550 | 51.5 / 91.5 / 88.6 | 70.5 | 2Ø14 | 4Ø12 / 4Ø12 | Ø8@125/300 | 0.2/16.0 |  |
| BY1_0_1 | KL25 | 300×550 | 54.7 / 98.0 / 99.9 | 81.8 | 2Ø14 | 5Ø12 / 5Ø12 | Ø8@125/300 | 1.0/20.0 |  |
| BY1_1_1 | KL18 | 300×550 | 51.4 / 92.5 / 88.8 | 67.9 | 2Ø14 | 3Ø14 / 4Ø12 | Ø8@125/300 | 0.3/16.0 |  |
| BY2_0_1 | KL25 | 300×550 | 53.4 / 97.3 / 99.3 | 80.8 | 2Ø14 | 5Ø12 / 5Ø12 | Ø8@125/300 | 1.0/20.0 |  |
| BY2_1_1 | KL17 | 300×550 | 51.4 / 92.5 / 88.7 | 67.9 | 2Ø14 | 4Ø12 / 4Ø12 | Ø8@125/300 | 0.3/16.0 |  |
| BY3_0_1 | KL22 | 300×550 | 45.1 / 93.5 / 95.3 | 73.2 | 2Ø12 | 3Ø14 / 5Ø12 | Ø8@125/300 | 0.8/20.0 |  |
| BY3_1_1 | KL17 | 300×550 | 51.6 / 91.4 / 88.5 | 70.5 | 2Ø14 | 4Ø12 / 4Ø12 | Ø8@125/300 | 0.2/16.0 |  |
| BX0_0_2 | KL7 | 300×500 | 30.0 / 70.4 / 72.7 | 61.6 | 2Ø12 | 2Ø16 / 2Ø16 | Ø8@125/300 | 0.6/18.0 |  |
| BX1_0_2 | KL7 | 300×500 | 28.2 / 68.9 / 67.6 | 60.0 | 2Ø12 | 2Ø16 / 2Ø16 | Ø8@125/300 | 0.5/18.0 |  |
| BX2_0_2 | KL3 | 300×500 | 28.5 / 67.5 / 66.8 | 56.7 | 2Ø12 | 2Ø16 / 2Ø16 | Ø8@125/300 | 0.3/16.0 |  |
| BX0_1_2 | KL11 | 300×500 | 36.2 / 73.4 / 74.0 | 64.7 | 2Ø12 | 2Ø16 / 4Ø12 | Ø8@125/300 | 0.6/18.0 |  |
| BX1_1_2 | KL7 | 300×500 | 34.9 / 70.5 / 69.4 | 63.5 | 2Ø12 | 2Ø16 / 2Ø16 | Ø8@125/300 | 0.6/18.0 |  |
| BX2_1_2 | KL3 | 300×500 | 27.3 / 67.1 / 68.3 | 53.4 | 2Ø12 | 2Ø16 / 2Ø16 | Ø8@125/300 | 0.4/16.0 |  |
| BX0_2_2 | KL7 | 300×500 | 29.6 / 70.0 / 72.6 | 61.4 | 2Ø12 | 2Ø16 / 2Ø16 | Ø8@125/300 | 0.6/18.0 |  |
| BX1_2_2 | KL7 | 300×500 | 27.8 / 68.6 / 67.4 | 59.7 | 2Ø12 | 2Ø16 / 2Ø16 | Ø8@125/300 | 0.5/18.0 |  |
| BX2_2_2 | KL3 | 300×500 | 28.6 / 67.6 / 66.6 | 56.8 | 2Ø12 | 2Ø16 / 2Ø16 | Ø8@125/300 | 0.3/16.0 |  |
| BY0_0_2 | KL21 | 300×550 | 41.5 / 80.5 / 82.5 | 72.9 | 2Ø12 | 2Ø16 / 4Ø12 | Ø8@125/300 | 0.8/20.0 |  |
| BY0_1_2 | KL16 | 300×550 | 32.4 / 73.4 / 72.4 | 60.4 | 2Ø12 | 2Ø16 / 2Ø16 | Ø8@125/300 | 0.2/16.0 |  |
| BY1_0_2 | KL24 | 300×550 | 52.1 / 86.4 / 85.9 | 79.6 | 2Ø14 | 4Ø12 / 4Ø12 | Ø8@125/300 | 0.9/20.0 |  |
| BY1_1_2 | KL16 | 300×550 | 30.6 / 72.3 / 74.7 | 56.7 | 2Ø12 | 2Ø16 / 2Ø16 | Ø8@125/300 | 0.3/16.0 |  |
| BY2_0_2 | KL24 | 300×550 | 50.8 / 85.6 / 85.3 | 78.7 | 2Ø14 | 4Ø12 / 4Ø12 | Ø8@125/300 | 0.9/20.0 |  |
| BY2_1_2 | KL16 | 300×550 | 30.7 / 72.4 / 74.5 | 56.8 | 2Ø12 | 2Ø16 / 2Ø16 | Ø8@125/300 | 0.3/16.0 |  |
| BY3_0_2 | KL20 | 300×550 | 40.3 / 79.7 / 81.9 | 71.9 | 2Ø12 | 2Ø16 / 2Ø16 | Ø8@125/300 | 0.7/20.0 |  |
| BY3_1_2 | KL16 | 300×550 | 32.5 / 73.4 / 72.3 | 60.4 | 2Ø12 | 2Ø16 / 2Ø16 | Ø8@125/300 | 0.2/16.0 |  |
| BX0_0_3 | KL6 | 300×500 | 21.6 / 34.8 / 39.7 | 37.4 | 2Ø12 | 2Ø12 / 2Ø12 | Ø8@125/300 | 0.4/18.0 |  |
| BX1_0_3 | KL6 | 300×500 | 18.8 / 37.2 / 35.3 | 35.6 | 2Ø12 | 2Ø12 / 2Ø12 | Ø8@125/300 | 0.3/18.0 |  |
| BX2_0_3 | KL1 | 300×500 | 15.6 / 34.8 / 31.9 | 30.5 | 2Ø12 | 2Ø12 / 2Ø12 | Ø8@125/300 | 0.2/16.0 |  |
| BX0_1_3 | KL9 | 300×500 | 39.6 / 46.1 / 61.7 | 67.2 | 2Ø12 | 2Ø14 / 3Ø12 | Ø8@125/300 | 0.8/18.0 |  |
| BX1_1_3 | KL8 | 300×500 | 34.1 / 59.0 / 54.0 | 63.5 | 2Ø12 | 3Ø12 / 2Ø14 | Ø8@125/300 | 0.6/18.0 |  |
| BX2_1_3 | KL2 | 300×500 | 27.5 / 49.2 / 39.6 | 54.7 | 2Ø12 | 2Ø14 / 2Ø12 | Ø8@125/300 | 0.4/16.0 |  |
| BX0_2_3 | KL6 | 300×500 | 21.2 / 34.4 / 39.6 | 37.2 | 2Ø12 | 2Ø12 / 2Ø12 | Ø8@125/300 | 0.4/18.0 |  |
| BX1_2_3 | KL6 | 300×500 | 18.3 / 37.0 / 35.1 | 35.2 | 2Ø12 | 2Ø12 / 2Ø12 | Ø8@125/300 | 0.3/18.0 |  |
| BX2_2_3 | KL1 | 300×500 | 15.7 / 35.0 / 31.7 | 30.6 | 2Ø12 | 2Ø12 / 2Ø12 | Ø8@125/300 | 0.2/16.0 |  |
| BY0_0_3 | KL19 | 300×550 | 31.8 / 39.9 / 45.8 | 45.9 | 2Ø12 | 2Ø12 / 2Ø12 | Ø8@125/300 | 0.6/20.0 |  |
| BY0_1_3 | KL14 | 300×550 | 16.5 / 38.6 / 33.2 | 32.7 | 2Ø12 | 2Ø12 / 2Ø12 | Ø8@125/300 | 0.1/16.0 |  |
| BY1_0_3 | KL23 | 300×550 | 58.7 / 54.7 / 78.8 | 82.4 | 2Ø14 | 2Ø14 / 2Ø16 | Ø8@125/300 | 1.1/20.0 |  |
| BY1_1_3 | KL15 | 300×550 | 25.6 / 56.4 / 39.5 | 58.6 | 2Ø12 | 2Ø14 / 2Ø12 | Ø8@125/300 | 0.3/16.0 |  |
| BY2_0_3 | KL23 | 300×550 | 57.2 / 54.0 / 77.9 | 81.4 | 2Ø14 | 2Ø14 / 2Ø16 | Ø8@125/300 | 1.1/20.0 |  |
| BY2_1_3 | KL15 | 300×550 | 25.7 / 56.3 / 39.4 | 58.6 | 2Ø12 | 2Ø14 / 2Ø12 | Ø8@125/300 | 0.3/16.0 |  |
| BY3_0_3 | KL19 | 300×550 | 30.4 / 39.2 / 45.1 | 44.9 | 2Ø12 | 2Ø12 / 2Ø12 | Ø8@125/300 | 0.6/20.0 |  |
| BY3_1_3 | KL14 | 300×550 | 16.5 / 38.5 / 33.1 | 32.7 | 2Ø12 | 2Ø12 / 2Ø12 | Ø8@125/300 | 0.1/16.0 |  |

**Members failing a check: 0**

> Preliminary design only. Second-order effects, torsion, capacity design (strong column / weak beam),
> joints, foundations, anchorage/laps, crack widths and fire are NOT covered. Have a licensed engineer verify.
