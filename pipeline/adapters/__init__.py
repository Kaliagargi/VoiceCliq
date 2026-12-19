"""Concrete live model adapters. Each adapter calls a real inference service or local model.

Adapters import their SDKs lazily so the provider-independent core and its fast tests
do not require network access, credentials or model weights.
"""
