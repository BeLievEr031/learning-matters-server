/** Name of the database inside the throwaway test container. */
export const TEST_DATABASE_NAME = 'learning_matters_test';

/** Used when there is no test container, so nothing can reach a real database. */
export const UNREACHABLE_DATABASE_URL =
  'postgresql://no-test-db:no-test-db@127.0.0.1:1/no_test_database';
