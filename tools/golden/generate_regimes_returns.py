#!/usr/bin/env python3
"""
Reference values for `fitMarketRegimes`, `marketRegimeProbabilities`, `garchConditionalVariance`
(`@totalfinance/volatility`) and `autocorrelationAdjustedSharpe` (`@totalfinance/performance`).

Every expected value comes from this file or from a published Python package, and NONE from
TotalFinance:

  regime probabilities  every possible regime path written out and added up, for short series, and
                        statsmodels' MarkovRegression filter and smoother for a long one
  regime fit            scipy's general-purpose optimizer on a likelihood written here, from several
                        starting points; the library uses expectation-maximization instead
  GARCH variance        the `arch` package's own recursion
  adjusted Sharpe       Lo (2002), equation (20), from autocorrelations computed here, and
                        statsmodels' Newey-West regression for the t-statistic and p-value

The returns are simulated from the seeds below, rounded to 6 decimals and stored with the answers.

Needs numpy, scipy, statsmodels and arch (the versions used are recorded in the output):

    python3 tools/golden/generate_regimes_returns.py

Output (committed, so CI needs no Python):
  packages/volatility/test/fixtures/market-regimes-golden.json
  packages/performance/test/fixtures/autocorrelation-sharpe-golden.json
"""

from __future__ import annotations

import itertools
import json
import math
import os
import subprocess

import arch
import numpy as np
import scipy
import statsmodels
import statsmodels.api as sm
from arch.univariate import GARCH
from scipy.optimize import minimize

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
PRETTIER = os.path.join(ROOT, "node_modules", ".bin", "prettier")
VERSIONS = {
    "numpy": np.__version__,
    "scipy": scipy.__version__,
    "statsmodels": statsmodels.__version__,
    "arch": arch.__version__,
}


# ------------------------------------------------------------------------------------- simulation


def simulate_regimes(seed, size, means, deviations, transition):
    rng = np.random.default_rng(seed)
    state = 0
    returns = []
    for _ in range(size):
        returns.append(round(float(rng.normal(means[state], deviations[state])), 6))
        state = int(rng.choice(len(means), p=transition[state]))
    return returns


def simulate_autoregression(seed, size, mean, deviation, carry):
    rng = np.random.default_rng(seed)
    shocks = rng.normal(0.0, deviation, size)
    value = 0.0
    returns = []
    for shock in shocks:
        value = carry * value + float(shock)
        returns.append(round(mean + value, 6))
    return returns


# --------------------------------------------------------------------------- regime probabilities


def log_density(value, mean, variance):
    return -0.5 * (math.log(2.0 * math.pi * variance) + (value - mean) ** 2 / variance)


def enumerate_regimes(returns, model):
    """Joint probability of the returns with every possible path of regimes, one path at a time."""
    means, variances = model["means"], model["variances"]
    transition, initial = model["transitionMatrix"], model["initialProbabilities"]
    count, size = len(means), len(returns)
    smoothed = np.zeros((size, count))
    filtered = np.zeros((size, count))
    for length in range(1, size + 1):
        total = 0.0
        last = np.zeros(count)
        for path in itertools.product(range(count), repeat=length):
            weight = initial[path[0]]
            for step, state in enumerate(path):
                if step > 0:
                    weight *= transition[path[step - 1]][state]
                weight *= math.exp(log_density(returns[step], means[state], variances[state]))
            total += weight
            last[path[-1]] += weight
            if length == size:
                for step, state in enumerate(path):
                    smoothed[step, state] += weight
        filtered[length - 1] = last / total
    return {
        "logLikelihood": math.log(total),
        "filteredProbabilities": filtered.tolist(),
        "smoothedProbabilities": (smoothed / total).tolist(),
    }


SHORT_MODELS = [
    {
        "means": [0.001, -0.002],
        "variances": [0.00005, 0.0006],
        "transitionMatrix": [[0.95, 0.05], [0.12, 0.88]],
        "initialProbabilities": [0.6, 0.4],
    },
    {
        "means": [0.001, 0.0, -0.004],
        "variances": [0.00004, 0.0002, 0.0012],
        "transitionMatrix": [[0.9, 0.08, 0.02], [0.1, 0.85, 0.05], [0.0, 0.2, 0.8]],
        "initialProbabilities": [0.2, 0.5, 0.3],
    },
]
SHORT_RETURNS = [0.004, -0.011, 0.032, -0.027, 0.002, 0.0015, -0.006, 0.019]


def long_probabilities(returns, model):
    """statsmodels' filter and Kim smoother at fixed parameters."""
    transition = np.array(model["transitionMatrix"])
    # statsmodels moves its starting distribution two periods before it reads the first return, so
    # step back twice. main() checks the result against enumerate_regimes.
    before = np.array(model["initialProbabilities"])
    for _ in range(2):
        before = np.linalg.solve(transition.T, before)
    regression = sm.tsa.MarkovRegression(
        np.array(returns), k_regimes=2, trend="c", switching_variance=True
    )
    regression.initialize_known(before)
    parameters = [
        transition[0, 0],
        transition[1, 0],
        *model["means"],
        *model["variances"],
    ]
    result = regression.smooth(parameters)
    return {
        "logLikelihood": float(result.llf),
        "filteredProbabilities": np.asarray(result.filtered_marginal_probabilities).tolist(),
        "smoothedProbabilities": np.asarray(result.smoothed_marginal_probabilities).tolist(),
    }


# ------------------------------------------------------------------------------------- regime fit


def log_likelihood(parameters, returns):
    """Forward recursion, rescaled at each return and written for this file."""
    means, variances, transition, initial = parameters
    exponents = -0.5 * (
        np.log(2.0 * np.pi * variances) + (returns[:, None] - means) ** 2 / variances
    )
    peaks = exponents.max(axis=1)
    densities = np.exp(exponents - peaks[:, None])
    total = float(peaks.sum())
    forward = initial * densities[0]
    for row in densities[1:]:
        size = forward.sum()
        if not size > 0.0:
            return -1e12  # A step so far out that the returns are impossible: send the search back.
        total += math.log(size)
        forward = (forward / size) @ transition * row
    size = forward.sum()
    return total + math.log(size) if size > 0.0 else -1e12


def unpack(theta, count, scale):
    means = theta[:count] * scale
    variances = np.exp(theta[count : 2 * count]) * scale * scale
    raw = np.zeros((count, count))
    raw[:, 1:] = theta[2 * count : 2 * count + count * (count - 1)].reshape(count, count - 1)
    transition = np.exp(raw - raw.max(axis=1, keepdims=True))
    return means, variances, transition / transition.sum(axis=1, keepdims=True)


def fit_by_optimizer(returns, count):
    """
    Highest likelihood over every model. The best starting distribution always puts all of its
    weight on one regime, because the likelihood is linear in it, so each one is tried in turn.
    """
    values = np.array(returns)
    scale = float(values.std())
    rng = np.random.default_rng(20270101)
    best = None
    for first in range(count):
        initial = np.zeros(count)
        initial[first] = 1.0
        for _ in range(4):
            stay = np.full((count, count), -3.0)
            np.fill_diagonal(stay, 0.0)
            start = np.concatenate(
                [
                    rng.normal(0.0, 0.2, count),
                    np.sort(rng.normal(0.0, 1.0, count)),
                    (stay - stay[:, :1])[:, 1:].ravel(),
                ]
            )

            def objective(theta):
                return -log_likelihood((*unpack(theta, count, scale), initial), values)

            result = minimize(objective, start, method="BFGS", options={"gtol": 1e-6, "maxiter": 2000})
            if best is None or result.fun < best[0]:
                best = (float(result.fun), result.x, first)
    value, theta, first = best
    means, variances, transition = unpack(theta, count, scale)
    order = np.argsort(variances)
    transition = transition[np.ix_(order, order)]
    size = len(returns)
    single = -0.5 * size * (math.log(2.0 * math.pi * float(values.var())) + 1.0)
    eigenvalues, vectors = np.linalg.eig(transition.T)
    shares = np.real(vectors[:, np.argmin(np.abs(eigenvalues - 1.0))])
    parameters = count * count + 2 * count - 1
    return {
        "logLikelihood": -value,
        "means": means[order].tolist(),
        "variances": variances[order].tolist(),
        "transitionMatrix": transition.tolist(),
        "firstRegime": int(np.where(order == first)[0][0]),
        "longRunShares": (shares / shares.sum()).tolist(),
        "bayesianInformationCriterion": parameters * math.log(size) + 2.0 * value,
        "singleRegimeBayesianInformationCriterion": 2.0 * math.log(size) - 2.0 * single,
    }


TWO_REGIMES = simulate_regimes(
    11, 1200, [0.0008, -0.0012], [0.006, 0.021], [[0.98, 0.02], [0.05, 0.95]]
)
THREE_REGIMES = simulate_regimes(
    12,
    1500,
    [0.0008, 0.0, -0.002],
    [0.004, 0.011, 0.03],
    [[0.97, 0.03, 0.0], [0.02, 0.96, 0.02], [0.0, 0.06, 0.94]],
)


# ------------------------------------------------------------------------------------------ GARCH


def garch_case(returns, omega, alpha, beta, mean=0.0):
    """The `arch` recursion, started so that the first variance is the long-run variance."""
    residuals = np.array(returns) - mean
    long_run = omega / (1.0 - alpha - beta)
    variances = np.zeros(len(returns))
    bounds = np.tile([1e-300, 1e300], (len(returns), 1))
    GARCH(p=1, o=0, q=1).compute_variance(
        np.array([omega, alpha, beta]), residuals, variances, long_run, bounds
    )
    return {
        "omega": omega,
        "alpha": alpha,
        "beta": beta,
        "meanReturn": mean,
        "conditionalVariances": variances.tolist(),
        "standardizedResiduals": (residuals / np.sqrt(variances)).tolist(),
        "nextVariance": float(omega + alpha * residuals[-1] ** 2 + beta * variances[-1]),
    }


# --------------------------------------------------------------------------------- adjusted Sharpe


def autocorrelation(values, lag):
    deviations = values - values.mean()
    return float((deviations[lag:] * deviations[: len(values) - lag]).sum() / (deviations**2).sum())


def sharpe_case(name, returns, periods, rate, lag):
    values = np.array(returns)
    excess = values - rate / periods
    ordinary = float(excess.mean() / excess.std(ddof=1))
    regression = sm.OLS(excess, np.ones(len(excess))).fit(
        cov_type="HAC", cov_kwds={"maxlags": lag, "use_correction": False}
    )
    case = {
        "name": name,
        "periodsPerYear": periods,
        "riskFreeRate": rate,
        "maximumLag": lag,
        "sharpe": ordinary * math.sqrt(periods),
        "autocorrelations": [autocorrelation(values, k) for k in range(1, lag + 1)],
        "tStatistic": float(regression.tvalues[0]),
        "pValue": float(regression.pvalues[0]),
    }
    if lag == periods - 1:
        # Lo's equation (20): SR(q) = q / sqrt(q + 2 * sum((q - k) * rho_k)) * SR.
        extra = sum((periods - k) * autocorrelation(values, k) for k in range(1, periods))
        case["adjustedSharpe"] = periods / math.sqrt(periods + 2.0 * extra) * ordinary
    return case


SMOOTHED = simulate_autoregression(21, 240, 0.008, 0.02, 0.4)
REVERSING = simulate_autoregression(22, 600, 0.0006, 0.01, -0.2)


def write(path, payload):
    target = os.path.join(ROOT, path)
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with open(target, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, indent=2, ensure_ascii=False)
        handle.write("\n")
    subprocess.run([PRETTIER, "--write", target], check=True)


def main():
    paths = enumerate_regimes(SHORT_RETURNS, SHORT_MODELS[0])
    package = long_probabilities(SHORT_RETURNS, SHORT_MODELS[0])
    for name, values in paths.items():
        assert np.allclose(values, package[name], rtol=0, atol=1e-10), name

    write(
        "packages/volatility/test/fixtures/market-regimes-golden.json",
        {
            "about": "Written by tools/golden/generate_regimes_returns.py. Simulated returns, not market data.",
            "versions": VERSIONS,
            "shortReturns": SHORT_RETURNS,
            "everyPath": [
                {"model": model, **enumerate_regimes(SHORT_RETURNS, model)} for model in SHORT_MODELS
            ],
            "twoRegimeReturns": TWO_REGIMES,
            "statsmodels": {
                "model": SHORT_MODELS[0],
                "observations": 300,
                **long_probabilities(TWO_REGIMES[:300], SHORT_MODELS[0]),
            },
            "twoRegimeFit": fit_by_optimizer(TWO_REGIMES, 2),
            "threeRegimeReturns": THREE_REGIMES,
            "threeRegimeFit": fit_by_optimizer(THREE_REGIMES, 3),
            "garch": [
                garch_case(TWO_REGIMES[:300], 2e-6, 0.08, 0.9),
                garch_case(TWO_REGIMES[:300], 5e-6, 0.15, 0.8, mean=0.0007),
            ],
        },
    )
    write(
        "packages/performance/test/fixtures/autocorrelation-sharpe-golden.json",
        {
            "about": "Written by tools/golden/generate_regimes_returns.py. Simulated returns, not market data.",
            "versions": VERSIONS,
            "monthly": SMOOTHED,
            "daily": REVERSING,
            "cases": {
                "monthly": [
                    sharpe_case("monthly returns that run on, Lo's formula", SMOOTHED, 12, 0.03, 11),
                    sharpe_case("monthly returns that run on, four lags", SMOOTHED, 12, 0.03, 4),
                    sharpe_case("no lags at all", SMOOTHED, 12, 0.0, 0),
                ],
                "daily": [sharpe_case("daily returns that reverse", REVERSING, 252, 0.04, 5)],
            },
        },
    )


if __name__ == "__main__":
    main()
