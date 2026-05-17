import { main } from '../src/cli/index';

void main(process.argv).then((code) => {
  process.exitCode = code;
});
