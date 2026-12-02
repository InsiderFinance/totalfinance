# TotalFinance indicator compatibility matrix

TotalFinance names and aliases from TA-Lib, pandas-ta, TradingView and TAAPI. Any name below resolves via `resolveIndicator` (case-insensitive). 303 of 351 registered indicators are mapped.

## transform (8)

| TotalFinance    | TA-Lib     | pandas-ta           | TradingView    | TAAPI (qualified)         |
| --------------- | ---------- | ------------------- | -------------- | ------------------------- |
| `averagePrice`  | `AVGPRICE` | `avgprice`, `ohlc4` | Average Price  | `taapi:avgprice`          |
| `heikinAshi`    | —          | `ha`                | Heikin Ashi    | `taapi:heikinashicandles` |
| `logReturns`    | —          | `log_return`        | —              | —                         |
| `medianPrice`   | `MEDPRICE` | `hl2`, `medprice`   | Median Price   | `taapi:medprice`          |
| `returns`       | —          | `percent_return`    | —              | —                         |
| `trueRange`     | `TRANGE`   | `true_range`        | —              | `taapi:trange`            |
| `typicalPrice`  | `TYPPRICE` | `hlc3`, `typprice`  | Typical Price  | `taapi:typprice`          |
| `weightedClose` | `WCLPRICE` | `wcp`               | Weighted Close | `taapi:wclprice`          |

## moving-average (29)

| TotalFinance              | TA-Lib     | pandas-ta  | TradingView         | TAAPI (qualified)             |
| ------------------------- | ---------- | ---------- | ------------------- | ----------------------------- |
| `alma`                    | —          | `alma`     | ALMA                | —                             |
| `dema`                    | `DEMA`     | `dema`     | —                   | `taapi:dema`                  |
| `ema`                     | `EMA`      | `ema`      | EMA                 | `taapi:ema`                   |
| `fwma`                    | —          | `fwma`     | —                   | —                             |
| `gannHighLowActivator`    | —          | `hilo`     | Gann HiLo Activator | `taapi:hiloact`               |
| `hma`                     | —          | `hma`      | HMA                 | `taapi:hma`                   |
| `holtWinterMovingAverage` | —          | `hwma`     | —                   | —                             |
| `jma`                     | —          | `jma`      | —                   | —                             |
| `kama`                    | `KAMA`     | `kama`     | —                   | `taapi:kama`                  |
| `mama`                    | `MAMA`     | `mama`     | —                   | `taapi:mama`                  |
| `mcginley`                | —          | `mcgd`     | McGinley Dynamic    | —                             |
| `midpoint`                | `MIDPOINT` | `midpoint` | —                   | `taapi:midpoint`              |
| `midprice`                | `MIDPRICE` | `midprice` | —                   | `taapi:midprice`              |
| `movingAverage`           | `MA`       | `ma`       | —                   | `taapi:ma`                    |
| `movingAverageRibbon`     | —          | `mmar`     | —                   | —                             |
| `pascalWma`               | —          | `pwma`     | —                   | —                             |
| `rainbowMovingAverage`    | —          | `rainbow`  | —                   | —                             |
| `rma`                     | —          | `rma`      | RMA                 | `taapi:smma`, `taapi:wilders` |
| `sineWma`                 | —          | `sinwma`   | —                   | —                             |
| `sma`                     | `SMA`      | `sma`      | SMA                 | `taapi:sma`                   |
| `superSmoother`           | —          | `ssf`      | —                   | —                             |
| `symmetricWma`            | —          | `swma`     | —                   | —                             |
| `t3`                      | `T3`       | `t3`       | —                   | `taapi:t3`                    |
| `tema`                    | `TEMA`     | `tema`     | —                   | `taapi:tema`                  |
| `trima`                   | `TRIMA`    | `trima`    | —                   | `taapi:trima`                 |
| `vidya`                   | —          | `vidya`    | VIDYA               | —                             |
| `vwma`                    | —          | `vwma`     | VWMA                | `taapi:vwma`                  |
| `wma`                     | `WMA`      | `wma`      | WMA                 | `taapi:wma`                   |
| `zlema`                   | —          | `zlma`     | ZLEMA               | `taapi:zlema`                 |

## momentum (58)

| TotalFinance                | TA-Lib     | pandas-ta     | TradingView               | TAAPI (qualified)    |
| --------------------------- | ---------- | ------------- | ------------------------- | -------------------- |
| `acceleratorOscillator`     | —          | —             | —                         | `taapi:accosc`       |
| `apo`                       | `APO`      | `apo`         | —                         | `taapi:apo`          |
| `awesomeOscillator`         | —          | `ao`          | Awesome Oscillator        | `taapi:ao`           |
| `bias`                      | —          | `bias`        | —                         | —                    |
| `bop`                       | `BOP`      | `bop`         | —                         | `taapi:bop`          |
| `brar`                      | —          | `brar`        | —                         | —                    |
| `cci`                       | `CCI`      | `cci`         | CCI                       | `taapi:cci`          |
| `centerOfGravity`           | —          | `cg`          | —                         | —                    |
| `cfo`                       | —          | `cfo`         | —                         | —                    |
| `cmo`                       | `CMO`      | `cmo`         | —                         | `taapi:cmo`          |
| `coppock`                   | —          | `coppock`     | Coppock Curve             | `taapi:coppockcurve` |
| `cti`                       | —          | `cti`         | —                         | —                    |
| `doubleSmoothedStochastics` | —          | —             | —                         | `taapi:dss`          |
| `dpo`                       | —          | `dpo`         | —                         | `taapi:dpo`          |
| `efficiencyRatio`           | —          | `er`          | —                         | —                    |
| `elderRay`                  | —          | `eri`         | Elder Ray                 | —                    |
| `fisherTransform`           | —          | `fisher`      | Fisher Transform          | `taapi:fisher`       |
| `forecastOscillator`        | —          | `fosc`        | —                         | `taapi:fosc`         |
| `inertia`                   | —          | `inertia`     | —                         | —                    |
| `intradayMomentumIndex`     | —          | —             | —                         | `taapi:imi`          |
| `kdj`                       | —          | `kdj`         | KDJ                       | `taapi:kdj`          |
| `kst`                       | —          | `kst`         | KST                       | —                    |
| `laguerreRsi`               | —          | `lrsi`        | —                         | —                    |
| `macd`                      | `MACD`     | `macd`        | MACD                      | `taapi:macd`         |
| `macdExt`                   | `MACDEXT`  | `macdext`     | —                         | `taapi:macdext`      |
| `macdFix`                   | `MACDFIX`  | `macdfix`     | —                         | —                    |
| `mcClellanOscillator`       | —          | —             | —                         | `taapi:mcclellan`    |
| `momentum`                  | `MOM`      | `mom`         | —                         | `taapi:mom`          |
| `pgo`                       | —          | `pgo`         | —                         | —                    |
| `ppo`                       | `PPO`      | `ppo`         | —                         | `taapi:ppo`          |
| `projectionOscillator`      | —          | `po`          | —                         | —                    |
| `psychologicalLine`         | —          | `psl`         | —                         | —                    |
| `pvo`                       | —          | `pvo`         | —                         | —                    |
| `qqe`                       | —          | `qqe`         | QQE                       | —                    |
| `relativeVigorIndex`        | —          | `rvgi`        | RVGI                      | `taapi:rvgi`         |
| `roc`                       | `ROC`      | `roc`         | —                         | `taapi:roc`          |
| `rocp`                      | `ROCP`     | `rocp`        | —                         | `taapi:rocp`         |
| `rocr`                      | `ROCR`     | `rocr`        | —                         | `taapi:rocr`         |
| `rocr100`                   | `ROCR100`  | `rocr100`     | —                         | `taapi:rocr100`      |
| `rsi`                       | `RSI`      | `rsi`         | RSI                       | `taapi:rsi`          |
| `rsx`                       | —          | `rsx`         | —                         | —                    |
| `schaffTrendCycle`          | —          | `stc`         | Schaff Trend Cycle        | `taapi:stc`          |
| `slope`                     | —          | `slope`       | —                         | —                    |
| `smcSweep`                  | —          | `smc_sweep`   | —                         | —                    |
| `smiErgodic`                | —          | `smi`         | SMI Ergodic               | —                    |
| `squeeze`                   | —          | `squeeze`     | TTM Squeeze               | `taapi:squeeze`      |
| `squeezePro`                | —          | `squeeze_pro` | —                         | —                    |
| `stochastic`                | `STOCH`    | `stoch`       | Stochastic                | `taapi:stoch`        |
| `stochasticMomentumIndex`   | —          | —             | Stochastic Momentum Index | `taapi:smi`          |
| `stochFast`                 | `STOCHF`   | `stochf`      | —                         | `taapi:stochf`       |
| `stochRsi`                  | `STOCHRSI` | `stochrsi`    | Stochastic RSI            | `taapi:stochrsi`     |
| `tdSequential`              | —          | `td_seq`      | TD Sequential             | `taapi:tdsequential` |
| `trix`                      | `TRIX`     | `trix`        | —                         | `taapi:trix`         |
| `trixHistogram`             | —          | `trixh`       | —                         | —                    |
| `tsi`                       | —          | `tsi`         | TSI                       | `taapi:tsi`          |
| `ultimateOscillator`        | `ULTOSC`   | `uo`          | —                         | `taapi:ultosc`       |
| `volumeWeightedMacd`        | —          | `vwmacd`      | —                         | —                    |
| `williamsR`                 | `WILLR`    | `willr`       | Williams %R               | `taapi:willr`        |

## trend (38)

| TotalFinance               | TA-Lib                | pandas-ta               | TradingView         | TAAPI (qualified)                                    |
| -------------------------- | --------------------- | ----------------------- | ------------------- | ---------------------------------------------------- |
| `adx`                      | `ADX`                 | `adx`                   | ADX                 | `taapi:adx`, `taapi:dmi`                             |
| `adxr`                     | `ADXR`                | `adxr`                  | —                   | `taapi:adxr`                                         |
| `amat`                     | —                     | `amat`                  | —                   | —                                                    |
| `aroon`                    | `AROON`               | `aroon`                 | Aroon               | `taapi:aroon`                                        |
| `aroonOscillator`          | `AROONOSC`            | `aroonosc`              | —                   | `taapi:aroonosc`                                     |
| `centralPivotRange`        | —                     | `cpr`, `cpr_option`     | Central Pivot Range | —                                                    |
| `chandeKrollStop`          | —                     | `cksp`                  | Chande Kroll Stop   | —                                                    |
| `chandelierExit`           | —                     | `ce`                    | Chandelier Exit     | —                                                    |
| `choppinessIndex`          | —                     | `chop`                  | Choppiness Index    | `taapi:chop`                                         |
| `crossSignals`             | —                     | `xsignals`              | —                   | —                                                    |
| `decreasing`               | —                     | `decreasing`            | —                   | —                                                    |
| `dmi`                      | —                     | `dm`                    | —                   | `taapi:di`, `taapi:dm`                               |
| `dx`                       | `DX`                  | `dx`                    | —                   | `taapi:dx`                                           |
| `exponentialDecay`         | —                     | `edecay`                | —                   | `taapi:edecay`                                       |
| `ichimoku`                 | —                     | `ichimoku`              | Ichimoku Cloud      | `taapi:ichimoku`                                     |
| `increasing`               | —                     | `increasing`            | —                   | —                                                    |
| `linearDecay`              | —                     | `decay`, `linear_decay` | —                   | `taapi:decay`                                        |
| `linreg`                   | `LINEARREG`           | `linreg`                | —                   | `taapi:linearreg`, `taapi:linreg`                    |
| `linregAngle`              | `LINEARREG_ANGLE`     | `linregangle`           | —                   | `taapi:linearreg_angle`                              |
| `linregIntercept`          | `LINEARREG_INTERCEPT` | `linregintercept`       | —                   | `taapi:linearreg_intercept`, `taapi:linregintercept` |
| `linregSlope`              | `LINEARREG_SLOPE`     | `linregslope`           | —                   | `taapi:linearreg_slope`, `taapi:linregslope`         |
| `longRun`                  | —                     | `long_run`              | —                   | —                                                    |
| `minusDI`                  | `MINUS_DI`            | —                       | —                   | `taapi:minus_di`                                     |
| `minusDM`                  | `MINUS_DM`            | `minus_dm`              | —                   | `taapi:minus_dm`                                     |
| `plusDI`                   | `PLUS_DI`             | —                       | —                   | `taapi:plus_di`                                      |
| `plusDM`                   | `PLUS_DM`             | `plus_dm`               | —                   | `taapi:plus_dm`                                      |
| `pMax`                     | —                     | `pmax`                  | PMax                | —                                                    |
| `psar`                     | `SAR`                 | `psar`                  | Parabolic SAR       | `taapi:psar`, `taapi:sar`                            |
| `psarExt`                  | `SAREXT`              | `sarext`                | —                   | `taapi:sarext`                                       |
| `qstick`                   | —                     | `qstick`                | —                   | `taapi:qstick`                                       |
| `shortRun`                 | —                     | `short_run`             | —                   | —                                                    |
| `supertrend`               | —                     | `supertrend`            | Supertrend          | `taapi:supertrend`                                   |
| `trendSignals`             | —                     | `tsignals`              | —                   | —                                                    |
| `tsf`                      | `TSF`                 | `tsf`                   | —                   | `taapi:tsf`                                          |
| `ttmTrend`                 | —                     | `ttm_trend`             | TTM Trend           | —                                                    |
| `verticalHorizontalFilter` | —                     | `vhf`                   | —                   | `taapi:vhf`                                          |
| `vortex`                   | —                     | `vortex`                | Vortex              | `taapi:vortex`                                       |
| `williamsAlligator`        | —                     | —                       | —                   | `taapi:williamsalligator`                            |

## volatility (19)

| TotalFinance              | TA-Lib   | pandas-ta         | TradingView               | TAAPI (qualified)        |
| ------------------------- | -------- | ----------------- | ------------------------- | ------------------------ |
| `aberration`              | —        | `aberration`      | —                         | —                        |
| `accelerationBands`       | —        | `accbands`        | Acceleration Bands        | `taapi:accbands`         |
| `atr`                     | `ATR`    | `atr`             | ATR                       | `taapi:atr`              |
| `averageDailyRange`       | —        | —                 | —                         | `taapi:adr`              |
| `bbands`                  | `BBANDS` | `bbands`          | Bollinger Bands           | `taapi:bbands`           |
| `bollingerBandWidth`      | —        | —                 | —                         | `taapi:bbw`              |
| `chaikinVolatility`       | —        | `cvi`             | —                         | `taapi:cvi`              |
| `donchian`                | —        | `donchian`        | Donchian Channels         | `taapi:donchianchannels` |
| `elderThermometer`        | —        | `thermo`          | —                         | —                        |
| `historicalVolatility`    | —        | `hvol`, `avolume` | —                         | `taapi:volatility`       |
| `holtWinterChannel`       | —        | `hwc`             | —                         | —                        |
| `keltner`                 | —        | `kc`              | Keltner Channels          | `taapi:keltnerchannels`  |
| `massIndex`               | —        | `massi`           | Mass Index                | `taapi:mass`             |
| `natr`                    | `NATR`   | `natr`            | —                         | `taapi:natr`             |
| `priceDistance`           | —        | `pdist`           | —                         | —                        |
| `relativeVolatilityIndex` | —        | `rvi`             | Relative Volatility Index | —                        |
| `standardDeviation`       | `STDDEV` | `stdev`           | —                         | `taapi:stddev`           |
| `ulcerIndex`              | —        | `ui`              | Ulcer Index               | —                        |
| `variance`                | `VAR`    | `variance`        | —                         | `taapi:var`              |

## volume (19)

| TotalFinance              | TA-Lib  | pandas-ta  | TradingView               | TAAPI (qualified) |
| ------------------------- | ------- | ---------- | ------------------------- | ----------------- |
| `adLine`                  | `AD`    | `ad`       | Accumulation/Distribution | `taapi:ad`        |
| `archerObv`               | —       | `aobv`     | —                         | —                 |
| `chaikinMoneyFlow`        | —       | `cmf`      | CMF                       | `taapi:cmf`       |
| `chaikinOscillator`       | `ADOSC` | `adosc`    | —                         | `taapi:adosc`     |
| `easeOfMovement`          | —       | `eom`      | Ease of Movement          | `taapi:eom`       |
| `forceIndex`              | —       | `efi`      | Force Index               | —                 |
| `klinger`                 | —       | `kvo`      | Klinger Oscillator        | —                 |
| `kvo`                     | —       | —          | —                         | `taapi:kvo`       |
| `marketFacilitationIndex` | —       | `marketfi` | Market Facilitation Index | `taapi:marketfi`  |
| `mfi`                     | `MFI`   | `mfi`      | Money Flow Index          | `taapi:mfi`       |
| `nvi`                     | —       | `nvi`      | —                         | `taapi:nvi`       |
| `obv`                     | `OBV`   | `obv`      | OBV                       | `taapi:obv`       |
| `priceVolume`             | —       | `pvol`     | —                         | —                 |
| `priceVolumeRank`         | —       | `pvr`      | —                         | —                 |
| `pvi`                     | —       | `pvi`      | —                         | `taapi:pvi`       |
| `pvt`                     | —       | `pvt`      | Price Volume Trend        | —                 |
| `volumeOscillator`        | —       | `vosc`     | Volume Oscillator         | `taapi:vosc`      |
| `vwap`                    | —       | `vwap`     | VWAP                      | `taapi:vwap`      |
| `williamsAd`              | —       | `wad`      | Williams A/D              | `taapi:wad`       |

## cycle (9)

| TotalFinance  | TA-Lib         | pandas-ta      | TradingView | TAAPI (qualified)    |
| ------------- | -------------- | -------------- | ----------- | -------------------- |
| `dsp`         | —              | `dsp`          | —           | —                    |
| `ebsw`        | —              | `ebsw`         | —           | —                    |
| `htDcPeriod`  | `HT_DCPERIOD`  | `ht_dcperiod`  | —           | `taapi:ht_dcperiod`  |
| `htDcPhase`   | `HT_DCPHASE`   | `ht_dcphase`   | —           | `taapi:ht_dcphase`   |
| `htPhasor`    | `HT_PHASOR`    | `ht_phasor`    | —           | `taapi:ht_phasor`    |
| `htSine`      | `HT_SINE`      | `ht_sine`      | —           | `taapi:ht_sine`      |
| `htTrendline` | `HT_TRENDLINE` | `ht_trendline` | —           | `taapi:ht_trendline` |
| `htTrendMode` | `HT_TRENDMODE` | `ht_trendmode` | —           | `taapi:ht_trendmode` |
| `msw`         | —              | `msw`          | —           | `taapi:msw`          |

## math (26)

| TotalFinance       | TA-Lib  | pandas-ta   | TradingView | TAAPI (qualified)         |
| ------------------ | ------- | ----------- | ----------- | ------------------------- |
| `abs`              | —       | —           | —           | `taapi:abs`               |
| `acos`             | `ACOS`  | `acos`      | —           | `taapi:acos`              |
| `add`              | `ADD`   | `add`       | —           | `taapi:add`               |
| `asin`             | `ASIN`  | `asin`      | —           | `taapi:asin`              |
| `atan`             | `ATAN`  | `atan`      | —           | `taapi:atan`              |
| `ceil`             | `CEIL`  | `ceil`      | —           | `taapi:ceil`              |
| `cos`              | `COS`   | `cos`       | —           | `taapi:cos`               |
| `cosh`             | `COSH`  | `cosh`      | —           | `taapi:cosh`              |
| `crossany`         | —       | `crossany`  | —           | —                         |
| `crossover`        | —       | `crossover` | —           | —                         |
| `degreesToRadians` | —       | —           | —           | `taapi:torad`             |
| `div`              | `DIV`   | `div`       | —           | `taapi:div`               |
| `exp`              | `EXP`   | `exp`       | —           | `taapi:exp`               |
| `floor`            | `FLOOR` | `floor`     | —           | `taapi:floor`             |
| `ln`               | `LN`    | `ln`        | —           | `taapi:ln`                |
| `log10`            | `LOG10` | `log10`     | —           | `taapi:log10`             |
| `mult`             | `MULT`  | `mult`      | —           | `taapi:mul`, `taapi:mult` |
| `radiansToDegrees` | —       | —           | —           | `taapi:todeg`             |
| `round`            | —       | —           | —           | `taapi:round`             |
| `sin`              | `SIN`   | `sin`       | —           | `taapi:sin`               |
| `sinh`             | `SINH`  | `sinh`      | —           | `taapi:sinh`              |
| `sqrt`             | `SQRT`  | `sqrt`      | —           | `taapi:sqrt`              |
| `sub`              | `SUB`   | `sub`       | —           | `taapi:sub`               |
| `tan`              | `TAN`   | `tan`       | —           | `taapi:tan`               |
| `tanh`             | `TANH`  | `tanh`      | —           | `taapi:tanh`              |
| `trunc`            | —       | —           | —           | `taapi:trunc`             |

## performance (1)

| TotalFinance | TA-Lib | pandas-ta  | TradingView | TAAPI (qualified) |
| ------------ | ------ | ---------- | ----------- | ----------------- |
| `drawdown`   | —      | `drawdown` | —           | —                 |

## statistic (24)

| TotalFinance              | TA-Lib        | pandas-ta      | TradingView | TAAPI (qualified)          |
| ------------------------- | ------------- | -------------- | ----------- | -------------------------- |
| `barSince`                | —             | —              | BarsSince   | —                          |
| `beta`                    | `BETA`        | `beta`         | —           | `taapi:beta`               |
| `correl`                  | `CORREL`      | `correl`       | —           | `taapi:correl`             |
| `entropy`                 | —             | `entropy`      | —           | —                          |
| `highestBars`             | —             | —              | HighestBars | —                          |
| `kurtosis`                | —             | `kurtosis`     | —           | —                          |
| `lag`                     | —             | —              | —           | `taapi:lag`                |
| `lowestBars`              | —             | —              | LowestBars  | —                          |
| `mad`                     | —             | `mad`, `md`    | —           | `taapi:avgdev`, `taapi:md` |
| `regressionStandardError` | —             | —              | —           | `taapi:stderr`             |
| `rollingMax`              | `MAX`         | `rolling_max`  | —           | `taapi:max`                |
| `rollingMaxIndex`         | `MAXINDEX`    | —              | —           | `taapi:maxindex`           |
| `rollingMedian`           | —             | `median`       | —           | —                          |
| `rollingMin`              | `MIN`         | `rolling_min`  | —           | `taapi:min`                |
| `rollingMinIndex`         | `MININDEX`    | —              | —           | `taapi:minindex`           |
| `rollingMinMax`           | `MINMAX`      | —              | —           | `taapi:minmax`             |
| `rollingMinMaxIndex`      | `MINMAXINDEX` | —              | —           | `taapi:minmaxindex`        |
| `rollingQuantile`         | —             | `quantile`     | —           | —                          |
| `rollingSum`              | `SUM`         | `rolling_sum`  | —           | `taapi:sum`                |
| `skew`                    | —             | `skew`         | —           | —                          |
| `standardError`           | —             | —              | —           | —                          |
| `tosStdevAll`             | —             | `tos_stdevall` | —           | —                          |
| `valueWhen`               | —             | —              | ValueWhen   | —                          |
| `zScore`                  | —             | `zscore`       | —           | —                          |

## candlestick (65)

| TotalFinance           | TA-Lib | pandas-ta    | TradingView | TAAPI (qualified)        |
| ---------------------- | ------ | ------------ | ----------- | ------------------------ |
| `abandonedBaby`        | —      | —            | —           | `taapi:abandonedbaby`    |
| `advanceBlock`         | —      | —            | —           | `taapi:advanceblock`     |
| `beltHold`             | —      | —            | —           | `taapi:belthold`         |
| `breakaway`            | —      | —            | —           | `taapi:breakaway`        |
| `cdlDoji`              | —      | `cdl_doji`   | —           | —                        |
| `cdlInside`            | —      | `cdl_inside` | —           | —                        |
| `cdlZ`                 | —      | `cdl_z`      | —           | —                        |
| `closingMarubozu`      | —      | —            | —           | `taapi:closingmarubozu`  |
| `concealBabySwallow`   | —      | —            | —           | `taapi:concealbabyswall` |
| `counterattack`        | —      | —            | —           | `taapi:counterattack`    |
| `darkCloudCover`       | —      | —            | —           | `taapi:darkcloudcover`   |
| `doji`                 | —      | —            | —           | `taapi:doji`             |
| `dojiStar`             | —      | —            | —           | `taapi:dojistar`         |
| `dragonflyDoji`        | —      | —            | —           | `taapi:dragonflydoji`    |
| `engulfing`            | —      | —            | —           | `taapi:engulfing`        |
| `eveningDojiStar`      | —      | —            | —           | `taapi:eveningdojistar`  |
| `eveningStar`          | —      | —            | —           | `taapi:eveningstar`      |
| `gapSideSideWhite`     | —      | —            | —           | `taapi:gapsidesidewhite` |
| `gravestoneDoji`       | —      | —            | —           | `taapi:gravestonedoji`   |
| `hammer`               | —      | —            | —           | `taapi:hammer`           |
| `hangingMan`           | —      | —            | —           | `taapi:hangingman`       |
| `harami`               | —      | —            | —           | `taapi:harami`           |
| `haramiCross`          | —      | —            | —           | `taapi:haramicross`      |
| `highWave`             | —      | —            | —           | `taapi:highwave`         |
| `hikkake`              | —      | —            | —           | `taapi:hikkake`          |
| `hikkakeMod`           | —      | —            | —           | `taapi:hikkakemod`       |
| `homingPigeon`         | —      | —            | —           | `taapi:homingpigeon`     |
| `identicalThreeCrows`  | —      | —            | —           | `taapi:identical3crows`  |
| `inNeck`               | —      | —            | —           | `taapi:inneck`           |
| `invertedHammer`       | —      | —            | —           | `taapi:invertedhammer`   |
| `kicking`              | —      | —            | —           | `taapi:kicking`          |
| `kickingByLength`      | —      | —            | —           | `taapi:kickingbylength`  |
| `ladderBottom`         | —      | —            | —           | `taapi:ladderbottom`     |
| `longLeggedDoji`       | —      | —            | —           | `taapi:longleggeddoji`   |
| `longLine`             | —      | —            | —           | `taapi:longline`         |
| `marubozu`             | —      | —            | —           | `taapi:marubozu`         |
| `matchingLow`          | —      | —            | —           | `taapi:matchinglow`      |
| `matHold`              | —      | —            | —           | `taapi:mathold`          |
| `morningDojiStar`      | —      | —            | —           | `taapi:morningdojistar`  |
| `morningStar`          | —      | —            | —           | `taapi:morningstar`      |
| `onNeck`               | —      | —            | —           | `taapi:onneck`           |
| `openingMarubozu`      | —      | —            | —           | `taapi:openingmarubozu`  |
| `piercing`             | —      | —            | —           | `taapi:piercing`         |
| `rickshawMan`          | —      | —            | —           | `taapi:rickshawman`      |
| `riseFallThreeMethods` | —      | —            | —           | `taapi:risefall3methods` |
| `separatingLines`      | —      | —            | —           | `taapi:separatinglines`  |
| `shootingStar`         | —      | —            | —           | `taapi:shootingstar`     |
| `shortLine`            | —      | —            | —           | `taapi:shortline`        |
| `spinningTop`          | —      | —            | —           | `taapi:spinningtop`      |
| `stalledPattern`       | —      | —            | —           | `taapi:stalledpattern`   |
| `stickSandwich`        | —      | —            | —           | `taapi:sticksandwich`    |
| `takuri`               | —      | —            | —           | `taapi:takuri`           |
| `tasukiGap`            | —      | —            | —           | `taapi:tasukigap`        |
| `threeBlackCrows`      | —      | —            | —           | `taapi:3blackcrows`      |
| `threeInside`          | —      | —            | —           | `taapi:3inside`          |
| `threeLineStrike`      | —      | —            | —           | `taapi:3linestrike`      |
| `threeOutside`         | —      | —            | —           | `taapi:3outside`         |
| `threeStarsInSouth`    | —      | —            | —           | `taapi:3starsinsouth`    |
| `threeWhiteSoldiers`   | —      | —            | —           | `taapi:3whitesoldiers`   |
| `thrusting`            | —      | —            | —           | `taapi:thrusting`        |
| `triStar`              | —      | —            | —           | `taapi:tristar`          |
| `twoCrows`             | —      | —            | —           | `taapi:2crows`           |
| `uniqueThreeRiver`     | —      | —            | —           | `taapi:unique3river`     |
| `upsideGapTwoCrows`    | —      | —            | —           | `taapi:upsidegap2crows`  |
| `xSideGapThreeMethods` | —      | —            | —           | `taapi:xsidegap3methods` |

## price-action (7)

| TotalFinance        | TA-Lib | pandas-ta | TradingView         | TAAPI (qualified) |
| ------------------- | ------ | --------- | ------------------- | ----------------- |
| `atrTrailingStop`   | —      | —         | ATR Trailing Stop   | —                 |
| `equalHighs`        | —      | —         | Equal Highs         | —                 |
| `equalLows`         | —      | —         | Equal Lows          | —                 |
| `fairValueGaps`     | —      | —         | Fair Value Gap      | —                 |
| `liquiditySweeps`   | —      | —         | Liquidity Sweep     | —                 |
| `orderBlocks`       | —      | —         | Order Block         | —                 |
| `swingTrailingStop` | —      | —         | Swing Trailing Stop | —                 |
