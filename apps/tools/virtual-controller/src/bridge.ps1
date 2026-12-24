# Between pico.ts and the Pico's second serial port (USB interface 2): each line in is sent, its
# answer goes out. Windows' own serial port, as Node's serialport takes up to 2 s to see an answer.
$ErrorActionPreference = 'Stop'
$found = Get-CimInstance Win32_PnPEntity -Filter "PNPDeviceID LIKE 'USB\\VID[_]1209&PID[_]4F54&MI[_]02%'" | Select-Object -First 1
if (-not $found -or $found.Name -notmatch '\((COM\d+)\)') { 'none'; exit }
$port = New-Object IO.Ports.SerialPort $Matches[1], 115200
$port.DtrEnable = $true; $port.NewLine = "`n"; $port.ReadTimeout = 1500; $port.WriteTimeout = 1500
try { $port.Open() } catch { 'busy'; exit }
$port.DiscardInBuffer()
'ready'
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try { $port.WriteLine($line); $port.ReadLine() } catch { "error $($_.Exception.Message)" }
}
try { $port.Close() } catch { }
