# Join WRFCoin testnet 888 on Windows

Use the sync-only node on a 64-bit Windows 10 or 11 PC. It downloads and verifies blocks. You can join from a home connection without a wallet, a bond, WSL, Docker or router port forwarding. Testnet coins have no monetary value.

## Install the preview

Use the preview offered on [Downloads](https://wrfcoin.com/downloads). The page names its release.

1. Open [Downloads](https://wrfcoin.com/downloads), select **Windows** and find **Sync node**. Save the Windows installer. The filename, release tag and SHA-256 appear next to the download.
2. In the download folder, open PowerShell and run the check command copied from the page. Match the entire SHA-256 against the published value for that file. Stop if it differs or the check fails.
3. This preview is unsigned, so Windows may say it protected your PC and Microsoft Defender may flag it. A matching hash proves this is the file we published, not that it is harmless. If the hash matched, choose **More info**, then **Run anyway**. If Defender quarantines it, leave it there: **do not add an antivirus exclusion or turn Defender off**. Update Defender, download again and check the hash. If it is still flagged, wait for a newer build.
4. If upgrading, choose **Start → Stop WRFCoin Node** and wait for it to stop. Keep your existing installation and data folder. Run the verified setup as the same Windows user without uninstalling or creating new keys. Open **Start → WRFCoin Node**. The node runs in the background and opens a local dashboard. It only needs outbound connections for sync. You can deny an incoming firewall request.

## Confirm the join

The installer includes the chain 888 configuration and the seed `seed.wrfcoin.com`. The launcher contacts peers automatically. Open **Start → WRFCoin Node Status** on the same PC to return to the dashboard.

- Check for at least one connected peer. During initial sync the block height should increase.
- Compare the height with the **Testnet** block explorer. A caught-up node pauses between blocks and advances as the network produces them.
- If you see no peers, check internet access and that the PC can resolve the seed name. If the dashboard will not open, check for a port conflict below. Use **Stop WRFCoin Node** before restarting. Closing a browser tab leaves the node running.

## Use separate ports for a second node

The Windows node uses local API port 8556 and peer-to-peer port 9000 by default. Its default dashboard is `http://127.0.0.1:8556/dashboard`. If another node on the same PC already uses those ports, give the Windows app its own pair.

1. Choose **Start → Stop WRFCoin Node**, then **Start → WRFCoin Node Data Folder**.
2. Open `reachable.conf` in that folder or create it as a plain text file with that exact name. In Notepad, use **Save as type → All files** to avoid adding a `.txt` extension.
3. Set `WRFCOIN_API_PORT` to `8566` and `WRFCOIN_P2P_PORT` to `9010`. Use one `NAME=number` line per setting. Replace an existing line for the same name and preserve other settings.
4. Save and start **WRFCoin Node** again. **WRFCoin Node Status** follows the new API port. The dashboard is now at `http://127.0.0.1:8566/dashboard`. Keep the API local to the PC. The P2P port is separate.

For more, see the sync checks and two-node sections of the [Windows node guide](https://github.com/wrfcoin/core4/blob/main/docs/operator/windows-node.md). Keep the node data folder and dashboard links private.
