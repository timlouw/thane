/**
 * Benchmark Entry Point
 *
 * This file bootstraps the benchmark component for js-framework-benchmark testing.
 * It follows the same pattern as vanillajs-lite for optimal performance.
 * 
 * For local testing, benchmark.css provides the required styles.
 * For the actual benchmark runner, /css/currentStyle.css is loaded from the benchmark infrastructure.
 */

// Import benchmark styles for local development (comment out when running actual benchmark)

import { mount } from 'wcf/compiler';
import { BenchmarkPage } from './components/benchmark.js';

// Mount the benchmark page
mount(BenchmarkPage);
