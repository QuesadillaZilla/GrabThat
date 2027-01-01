# Opens GrabThat on a Windows nobody is using (GitHub's), tries a few things and takes pictures of
# the screen: scripts/windows-look.ps1 <GrabThat.exe>. The pictures and the log go in "look".
# With -Setup <installer>, it looks at the installer first, and installs the app with it.
param([Parameter(Mandatory)][string]$Exe, [string]$Setup)

New-Item -ItemType Directory -Force look | Out-Null
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type -Namespace Win -Name Mouse -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(uint what, int x, int y, uint data, IntPtr extra);
'@
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds

function Look($name) {
  $p = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
  [System.Drawing.Graphics]::FromImage($p).CopyFromScreen($screen.Location, [System.Drawing.Point]::Empty, $screen.Size)
  $p.Save("$PWD\look\$name.png")
}
function Point-At($x, $y) { [Win.Mouse]::SetCursorPos($x, $y) | Out-Null }
function Click { [Win.Mouse]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero); [Win.Mouse]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero) }
function Right-Click { [Win.Mouse]::mouse_event(8, 0, 0, 0, [IntPtr]::Zero); [Win.Mouse]::mouse_event(16, 0, 0, 0, [IntPtr]::Zero) }
function Hold($down) { [Win.Mouse]::mouse_event($(if ($down) { 2 } else { 4 }), 0, 0, 0, [IntPtr]::Zero) }
# The pointer goes to GrabThat's button in the taskbar, which says how many windows it has.
function Point-AtTaskbar {
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $class = New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::ClassNameProperty), 'Shell_TrayWnd'
  $buttons = New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::ControlTypeProperty), ([System.Windows.Automation.ControlType]::Button)
  $bar = $root.FindFirst('Children', $class)
  if (-not $bar) { return $false }
  $it = $bar.FindAll('Descendants', $buttons) | Where-Object { $_.Current.Name -like 'GrabThat*' } | Select-Object -First 1
  if (-not $it) { return $false }
  $r = $it.Current.BoundingRectangle
  Point-At ([int]($r.X + $r.Width / 2)) ([int]($r.Y + $r.Height / 2))
  return $true
}
# The pointer goes to its icon by the clock, which Windows puts among the hidden ones at first.
function Point-AtClock {
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $buttons = New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::ControlTypeProperty), ([System.Windows.Automation.ControlType]::Button)
  foreach ($class in 'Shell_TrayWnd', 'TopLevelWindowForOverflowXamlIsland') {
    $named = New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::ClassNameProperty), $class
    $bar = $root.FindFirst('Children', $named)
    if (-not $bar) { continue }
    $all = @($bar.FindAll('Descendants', $buttons) | Where-Object { $_.Current.ClassName -like 'SystemTray.*' })
    $it = $all | Where-Object { $_.Current.Name -like 'GrabThat*' } | Select-Object -First 1
    if ($it) {
      $r = $it.Current.BoundingRectangle
      Point-At ([int]($r.X + $r.Width / 2)) ([int]($r.Y + $r.Height / 2))
      return $true
    }
    $arrow = $all | Where-Object { $_.Current.Name -like '*hidden icons*' } | Select-Object -First 1
    if ($arrow) {
      $r = $arrow.Current.BoundingRectangle
      Point-At ([int]($r.X + $r.Width / 2)) ([int]($r.Y + $r.Height / 2))
      Click; Start-Sleep 2
    }
  }
  return $false
}
function Press($keys) { [System.Windows.Forms.SendKeys]::SendWait($keys) }
# Clicks a button by its name, or how that starts, in any window of the app, as a screen reader would.
function Choose($name) {
  $root = [System.Windows.Automation.AutomationElement]::RootElement
  $buttons = New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::ControlTypeProperty), ([System.Windows.Automation.ControlType]::Button)
  $ours = New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::ProcessIdProperty), $first.Id
  foreach ($try in 1..10) {
    foreach ($w in $root.FindAll('Children', $ours)) {
      $it = $w.FindAll('Descendants', $buttons) | Where-Object { $_.Current.Name -like $name } | Select-Object -First 1
      if ($it) {
        # A button that opens a menu is expanded, not pressed.
        $how = $null
        if ($it.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$how)) { $how.Invoke() }
        elseif ($it.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$how)) { $how.Expand() }
        else { Write-Host "$name can't be pressed"; return $false }
        return $true
      }
    }
    Start-Sleep 1
  }
  return $false
}
function Ask($id) { Start-Process $Exe -ArgumentList "--do=$id" -NoNewWindow }
$problems = @()
function Check($ok, $what) { Write-Host "$(if ($ok) { 'ok  ' } else { 'NOT ' }) $what"; if (-not $ok) { $script:problems += $what } }
# How many are open, leaving out the helper that reads text, which closes by itself. Anything but one
# is described.
function Running {
  $all = @(Get-CimInstance Win32_Process -Filter "Name = 'GrabThat.exe'" | Where-Object CommandLine -NotMatch '--read-text')
  if ($all.Count -ne 1) {
    Write-Host "$($all.Count) open:"
    $all | ForEach-Object { Write-Host "  $($_.ProcessId), opened by $($_.ParentProcessId) at $($_.CreationDate): $($_.CommandLine)" }
    if ($first.HasExited) { Write-Host "  the first, $($first.Id), closed at $($first.ExitTime) with 0x$('{0:X8}' -f $first.ExitCode)" }
  }
  $all.Count
}

if ($Setup) {
  $shown = Start-Process $Setup -PassThru
  Start-Sleep 5
  Look '0-installer'
  Stop-Process -Id $shown.Id -Force
  $shown.WaitForExit()
  Start-Process $Setup -ArgumentList '/S' -Wait
  if (-not (Test-Path $Exe)) { throw "It isn't where it should be: $Exe" }
}

# In a debug build, its floating windows show in these pictures.
$env:GRABTHAT_SEEN = '1'
$env:RUST_BACKTRACE = '1'
$first = Start-Process $Exe -RedirectStandardError look\errors.txt -NoNewWindow -PassThru
$null = $first.Handle # without it, how it ended is lost
Start-Sleep 15
Look '1-opened'
Check ((Running) -eq 1) 'it opens and stays open'

if (Running) {
  Ask 'library'; Start-Sleep 5
  Look '2-library'
  Check ((Running) -eq 1) 'a second copy hands over and quits'
  Check (Choose 'Menu') 'the menu button opens'; Start-Sleep 1
  Look '2b-menu-button'
  Press '{ESC}'; Start-Sleep 1

  $x = $screen.Width - 6; $y = [int](($screen.Height + 8 - 56) / 2)
  Point-At $x $y; Start-Sleep 1
  Look '3-side-tab'
  Click; Start-Sleep 2
  Look '4-sidebar'
  Press '{ESC}'; Start-Sleep 1

  # Held on its way to the left side, with the line that shows where it would go.
  Point-At $x $y; Start-Sleep 1
  Hold $true
  foreach ($to in 0.8, 0.6, 0.4, 0.3, 0.25) { Point-At ([int]($screen.Width * $to)) ($y + 60); Start-Sleep -Milliseconds 250 }
  Look '4b-dragging'
  foreach ($to in 0.5, 0.8, 0.99) { Point-At ([int]($screen.Width * $to)) $y; Start-Sleep -Milliseconds 250 }
  Hold $false; Start-Sleep 1

  Ask 'region'; Start-Sleep 4
  Look '5-region'
  Press '{ESC}'; Start-Sleep 1

  Ask 'full'; Start-Sleep 4
  Look '6-captured'
  $taken = Get-ChildItem "$([Environment]::GetFolderPath('MyPictures'))\GrabThat" -Filter *.png -ErrorAction SilentlyContinue | Select-Object -First 1
  Check ([bool]$taken) 'the whole screen is captured and saved'
  if ($taken) { Copy-Item $taken.FullName look\capture.png }
  Check ((Running) -eq 1) 'it is still open'
  Start-Sleep 8
  Look '7-later'
  Check ((Running) -eq 1) 'and a little later'

  if (Point-AtTaskbar) {
    Right-Click; Start-Sleep 3
    Look '7b-taskbar-menu'
    Press '{ESC}'; Start-Sleep 1
  } else { Write-Host "its taskbar button wasn't found" }
  if (Point-AtClock) {
    Start-Sleep 1; Look '7c-clock-icon'
    Right-Click; Start-Sleep 2
    Look '7c-clock-menu'
    Press '{END}{UP}{UP}{UP}{RIGHT}'; Start-Sleep 1
    Look '7d-timed-capture'
    Press '{ESC}{ESC}'; Start-Sleep 1
  } else { Write-Host "its icon by the clock wasn't found"; Look '7c-no-clock-icon'; Press '{ESC}' }

  Write-Host "its printers: $((Get-Printer -ErrorAction SilentlyContinue | ForEach-Object Name) -join ', ')"
  # Their windows are Windows' own, so there's only a picture to go by.
  $more = Choose 'Export and save'; Start-Sleep 1
  Look '8-menu'
  Check $more 'the export menu opens'
  if ($more) {
    $print = Choose 'Print*'; Start-Sleep 5
    Look '9-print'
    Check $print 'Print can be chosen'
    Press '{ESC}'; Start-Sleep 2
  }
  $share = Choose 'Share'
  if (-not $share) { $share = (Choose 'Export and save') -and (Choose 'Share*') }
  Start-Sleep 5
  Look '10-share'
  Check $share 'Share can be chosen'
  Press '{ESC}'; Start-Sleep 1
  # The same from Windows itself, to tell its troubles from ours.
  if ($taken) {
    (New-Object -ComObject Shell.Application).NameSpace($taken.DirectoryName).ParseName($taken.Name).InvokeVerb('Windows.ModernShare')
    Start-Sleep 6
    Look '11-windows-share'
    Press '{ESC}'; Start-Sleep 1
  }
  Check ((Running) -eq 1) 'it is open after both'
}

Copy-Item "$env:LOCALAPPDATA\dev.grabthat.app\logs\*" look -ErrorAction SilentlyContinue
Write-Host '--- its log'; Get-Content look\*.log -ErrorAction SilentlyContinue
Write-Host '--- its errors'; Get-Content look\errors.txt -ErrorAction SilentlyContinue
Write-Host "--- what Windows says"
Get-WinEvent -FilterHashtable @{ LogName = 'Application'; ProviderName = 'Application Error', 'Windows Error Reporting' } -MaxEvents 4 -ErrorAction SilentlyContinue | ForEach-Object Message
Get-Process GrabThat -ErrorAction SilentlyContinue | Stop-Process -Force
if ($problems) { throw "Not right: $($problems -join '; ')" }
