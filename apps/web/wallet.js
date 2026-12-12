import { StellarWalletsKit } from '@creit.tech/stellar-wallets-kit/sdk';
import { VarialModule } from '@creit.tech/stellar-wallets-kit/modules/varial';

StellarWalletsKit.init({
  modules: [new VarialModule()],
  network: 'TESTNET',
});

export const connect = () => StellarWalletsKit.authModal();
export const getAddress = () => StellarWalletsKit.getAddress();
export const getNetwork = () => StellarWalletsKit.getNetwork();
export const signTransaction = (xdr, options) => StellarWalletsKit.signTransaction(xdr, options);
export const disconnect = () => StellarWalletsKit.disconnect();
