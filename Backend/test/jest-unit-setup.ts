// Disable msgpackr-extract optional native C++ V8 addon (transitive dependency of bullmq)
// during Jest runs: on Linux glibc + Node 22.14+, msgpackr-extract's V8 symbols (compiled
// against Node 22.2.0) are not multi-vm.Context safe and segfault Jest child workers.
process.env.MSGPACKR_NATIVE_ACCELERATION_DISABLED = 'true';
