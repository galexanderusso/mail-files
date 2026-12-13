// A stand-in for the reading thread that cannot be started at all: it fails before it is ready.
throw new Error('this thread cannot start');
