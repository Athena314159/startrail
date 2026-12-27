import { connect } from 'node:net';
// One SSH channel per desktop. No HTTP port, login material or shell interpolation.
const socket = connect('/run/startrail-studio.sock');
socket.on('error', () => process.exit(1));
socket.on('close', () => process.stdin.destroy());
process.stdout.on('error', () => socket.destroy());
process.stdin.pipe(socket).pipe(process.stdout);
