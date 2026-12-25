
## Quick fill (industry + weight)

On Step 2, after choosing an industry, pick a typical product from the **Quick fill** box, or just type the product weight (and unit). The tool fills size, handling type, gap, rate, fragility and conditions from the `presets` list in `products.js`.

- These values are TYPICAL EXAMPLES, not Ultraplast specifications and not customer data. Every filled field is marked "Suggested - check" and appears in the results as an assumption.
- Change any value: the badge becomes "Edited", and the running 3D conveyor and the "Suggested Ultraplast product" panel update live.
- Typed sizes are never overwritten. The suggested product comes from the Ultraplast catalogue; roller conveyors are not in it, so the panel says engineering will advise.
- To change the examples, edit `presets` in `products.js`.


## Frozen header and Costing button
The top bar stays in view while you scroll, on every page. The yellow **Costing** button asks for one-time approval; the owner approves or revokes it in the CostingAccess tab of the Google Sheet (see docs/COSTING.md). On the BOM and Catalogue pages the Costing link takes you to the planner and opens the same approval.

## Drive motor and sensors in the 3D view and drawings
Step 4 has a section **Drive motor and sensors**. Press **+ Add motor**, **+ Add photo-eye sensor**, **+ Add proximity sensor** or **+ Add other equipment**, then type what you know:
- Name or tag, and the rating exactly as you know it (e.g. `0.37 kW, 1440 rpm`).
- Position from the inlet (mm along the belt route), side (left or right of travel) and height above the belt top.
- Length, width and height of the body.

The live 3D view, the results 3D view and every drawing show the item at that place with a label and the values. Anything left blank is drawn as a grey placeholder and marked with `*` in the schedule. A motor left without a position is drawn at the discharge end. The tool never selects or sizes a motor or sensor.

## Hydraulic stand on inclined and declined sections

1. In Step 1 choose **Inclined** (or **Custom layout** and add an **Incline / decline** segment).
2. In Step 4, on the incline / decline row, tick **Support with hydraulic stand(s)**. Choose 1, 2 or 3 stands; optionally type the adjustable stroke (mm) and the cylinder / capacity exactly as you know it.
3. The 3D view shows a real-looking stand: twin cylinders with base plates, chrome rods, saddle under the frame, a hinge at the low end and a hand pump with hoses. Plain legs under that section are replaced by the stands.
4. **Raise / lower** (under the 3D view, while the belt runs): use Lower / Raise or the slider. The angle, rise and stand extension change live. Travel is half the stroke each way (150 mm placeholder if no stroke was typed). **Reset** returns to your entered height. **Keep this height** copies it into the route so results and drawings use it.
5. The drawings (plan, side elevation, a section through the stand, 3D DXF layer HYD3D) and sheet 2 carry the stands with a **Hydraulic stand schedule**: calculated stand height, typed stroke and typed rating.

The tool does not select or size cylinders, pumps, capacity or locking. Those sizes are placeholders; engineering review is required.

## Units panel (mm, m, ft, inch)

Beside the Metric / Imperial buttons in the header is a **Units** panel. Choose **Millimetres**, **Metres**, **Feet** or **Inches** and every length, height, radius and rise (entry boxes, results, 3D labels, PDF report) uses that one unit; your typed values are converted for you. Metric (m and mm) and Imperial (ft and in) still work as before. The drawing files (DXF / SVG) always stay in millimetres, the normal AutoCAD unit.

## Wrong measurement? Fix it on the results page

Above the 3D conveyor there is a **Wrong measurement?** box with the route length, each segment's length, turn angle, radius, incline run, rise and angle, plus inlet height, discharge height and belt width. Type the corrected value and press Enter: the 3D conveyor, drawings, results and PDF are recalculated at once. On an incline, changing the angle recalculates the rise and changing the rise recalculates the angle.

## Print watermark

Anything you print (browser Print or Save as PDF) carries a light diagonal **double-layer watermark** of the company full name and logo on every page. The downloaded PDF report and the SVG drawing sheets carry the same watermark (the PDF uses the ULTRAPLAST wordmark, because the logo image cannot be embedded there).

## Hydraulic stand: advanced 3D

Each stand has twin cylinders with a trunnion foot, head flange, chrome rod with extension scale bands and a **safety lock collar**, a **telescopic guide pillar** beside each cylinder with 50 mm scale ticks, base plates and anchor bolts, two hose circuits with clamps, and a **Hand pump** (handle, gauge, release knob, relief valve) or an **Electric power pack** with motor, valve block and an up / down pendant. Choose the pump unit on the segment row. In the lift panel, **Auto up / down (demo)** moves the section by itself so you can watch the stands extend and retract. All sizes are placeholders; nothing is selected or sized.

## Drawings: export everything together
On the results page the drawing card has **Download ALL drawings together (DXF for AutoCAD)**. One file holds the plan, floor layout, side elevation, end view, the equipment and route schedules, the title block and the 3D model (to the right of the 2D layout). Everything is full size in millimetres. **Download all sheets (SVG)** gives the same as two A3 sheets. Dimensions are lines and text (not editable AutoCAD dimension objects); the tests check that every dimension's length equals the number printed on it.

## Mobile castor lift stand (like a mobile inclined belt conveyor)

On an incline row, tick **Support with hydraulic stand(s)** and set **Stand type** to **Mobile castor lift stand**. The 3D view then shows a welded base frame on four castors with a push handle, a vertical lift column, a lift cylinder and a power pack (hand pump or electric), with the belt hinged at its low end. Optional boxes: base frame length, base frame width, castor height. Anything left blank is an indicative placeholder (grey, marked *). The Raise / Lower control works as for the other stand type.

On the results page, under **Engineering drawing (CAD)**, a separate **Mobile lift stand drawing** shows plan, side and front views with all dimensions and a dimension table. Download it as **DXF (AutoCAD)** or **SVG (A3)**. Black = entered, red = calculated, grey * = indicative. It is marked "INDICATIVE drawing - for engineering review, not for manufacture" and carries the company watermark. The tool does not select or size the frame, castors, cylinder, pump, motor or capacity.

## Movable conveyor switch (results page)

Above the 3D view, **Movable conveyor (on castors)** lists every incline and decline. Tick **Movable** and that segment gets the castor lift stand in the 3D view, the drawings and the separate stand drawing. Untick it and the incline goes back to a normal frame with plain legs: no stand in 3D, none in the drawings. (A floor stand chosen earlier on the same segment is replaced when you tick Movable.)

While Movable is on, sliders roll the whole conveyor around the floor like a truck-loading conveyor: **Drive forward / back**, **Side-step**, **Turn on the spot**, plus a driving demo and **Reset position**. This is a what-if; **Keep this position** saves the new start point and direction into your entries, and the drawings follow.

Update: a movable incline has **no fixed frame or plain legs**. Only the hydraulic lift stand at the front (high) end carries the belt: a short wheeled base on four castors with the lift column, cylinder and power pack. Raise / Lower moves that stand up and down, and the low end hinges on a small two-wheel axle so the whole conveyor can be rolled by its wheels. Base length and width are optional entries; blank means an indicative placeholder.

Update (from the reference video): the movable incline is drawn like a truck-loading conveyor - a wheeled base frame on four castors under the belt, the belt hinged on its front (low) end, a vertical lift column with lift cylinder and power pack under the belt that raises the high end, a handle loop on one side, and yellow hand rails on both sides of the incline. There are no plain fixed legs under the incline. The horizontal top section is the next straight segment of your route. The separate stand drawing shows the handle loop and hand rail dimensions too. Base length and width are optional entries; blank = indicative placeholder (grey, *).

Update: while Movable is on, the whole conveyor is one free-standing unit. There are no fixed legs anywhere (the horizontal top section is carried by the belt frame), and the Raise / Lower control tips the belt up and down for loading, with a wider placeholder range of plus or minus 500 mm if you have not entered a stroke. Switch Movable off to get the normal frame with legs back.

## Login, approval and admin Settings
Optional. When `auth.endpoint` in `config.js` is set, new users register (name, company, email, contact, purpose, password), verify an email OTP, and wait for Ultraplast super-admin approval before they can log in. Admins see a **Settings** button: users & approvals, mail (paste any mail id + app password), registration rules, database status, my account, audit log. Step-by-step setup with Neon and Vercel: `docs/BACKEND_SETUP.md`. While `endpoint` is empty the planner opens without login.


## Spiral conveyor (new)
- In step 1 choose the **Spiral conveyor** layout, or add a **+ Spiral** segment to any route.
- Enter the **centre-line radius**, the **number of turns** and the **total rise** (negative = descending), and the turn direction. Pitch per turn, slope, centre-line length and footprint are calculated (shown in red).
- The 2D plan (circles for inner / centre / outer radius), 3D view (indicative centre column and radial arms), drawings (plan, elevation, segment table, DXF/SVG), physics checks and report all include the spiral.
- A spiral is **not in the Ultraplast standard catalogue**: the tool gives geometry and checks only. Belt type for the helix, column and arm structure, drive and guarding are "Engineering review required". Example file: `examples/spiral-conveyor.json`.

## Side guide rails and hand rails
Inclined, declined, hydraulic-stand and spiral conveyors are drawn **without** side guide rails or yellow hand rails. Tick **Side guide rails required** (step 3, "Washdown, guarding and safety") to add them to the 3D view and drawings. Straight and curved flat conveyors are unchanged.

## Optional fields (admin)
Admin settings > **Optional fields**: untick a field to hide it from the form for all users, tick it again and it returns in the same place. Hidden fields are not used in the calculation. Required inputs cannot be hidden. The list is stored on the server (needs the updated backend `lib/app.js`).

## Drawing: component & option schedule
Sheet 2 (and the all-in-one DXF) now has a **Component & option schedule**: belt and frame width, frame depth, rollers, support legs (count, spacing, height range), side guide rails (ON with size, or "NOT ADDED"), every spiral dimension (radius, turns, rise, pitch, slope, inner / outer radius, footprint diameter, centre column), plus pointers to the equipment and hydraulic schedules. Each size is tagged entered, calculated, or indicative (*). The tool still does not select or size the drive, frame, column, cylinder or capacity.

## Plant layout drawing (factory-floor style)
The **Engineering drawing (CAD)** card now has a **Plant layout drawing**, in the style of a factory room layout: room outline with its name and ceiling / working height, drain trenches and other obstacles, upstream and downstream machines by name, the conveyor as a double line with flow arrows, every straight run dimensioned in mm and feet (for example "S1 2440 mm (8 ft)"), curves with radius and angle, the drive position, and a plant layout schedule. Downloads: **DXF** and **SVG (A3)**; it is also placed below the title block in the all-in-one DXF.
- Step 1 has a new optional box **Room / area name** (for example "Filling room"). Floor length and width draw the room; working height prints as ceiling height.
- Add trenches with **+ Add obstacle** and put "Drain trench" (or trench / drain / channel / pit) in the name: it is drawn hatched with its width ("200mm WIDE"). Other obstacles are drawn as labelled boxes.
- Type the upstream and downstream machine names in Step 3; each is drawn as a named box at the matching end (box size is a grey placeholder).
- Without a floor size a dashed box around the route is drawn and the drawing says so. A motor you did not enter is shown as a grey "DRIVE (not selected)" symbol.
- Black = entered, red = calculated, grey * = indicative. Indicative, for engineering review, not for manufacture. Example: `examples/plant-layout-filling-room.json`.

## Loading truck on an inclined conveyor (new)
When the route has an incline, the 3D view shows a tick-box **Show loading truck at the discharge end**. Ticking it draws a truck (chassis, cab, wheels, open body with side walls, tail gate and headboard) under the discharge, with a small illustrative heap of material, and the view refits. Choose **Across the conveyor end** (body centred under the discharge) or **In line, beyond the discharge** (belt head overhangs the body). For the in-line position, tick **Open tail gate** to lower the rear wall flat (with support chains) so the belt head enters the body like a real drop-gate truck; the checks then use the bed and the open gate instead of the rear wall. Type the real truck sizes (body length and width, bed height, side wall height, and the overhang for in-line); anything left blank is a grey * placeholder. The truck then appears in the plan, floor layout, side elevation, 3D view, plant layout, component schedule and DXF (layers TRUCK, TRUCK_IND, TRUCK3D). Calculated checks: drop to bed, discharge height above the side wall top, and belt-frame clearance to the wall top. If the discharge is not above the wall, or the belt frame would foul it, the tool says "ENGINEERING REVIEW". It does not select a truck or check axle load, reach or safety.

## Screw conveyor and bucket elevator (new)
Two more segment types, for the conveyor types in the Ultraplast types chart (Belt, Plastic modular, Inclined, Roller, Slat chain, Bucket elevator, Screw). Belt, modular, inclined and slat-chain routes already existed and are unchanged; the roller conveyor stays a recommendation entry.
- Step 1 layout cards **Screw conveyor** and **Bucket elevator**, or **+ Screw conveyor** / **+ Bucket elevator** in a multi-segment route.
- Screw: length and angle are required; screw diameter and pitch are optional (blank = grey * placeholder). Drawn as a trough with flights, drive end and a feed hopper.
- Bucket elevator: lift height is required; casing width, casing depth and bucket pitch are optional. Drawn as a vertical casing with boot, head, chute and buckets.
- They appear in 3D, plan, floor layout, side elevation, plant layout, component schedule, report, BOM and DXF. Example: `examples/screw-and-bucket-elevator.json`.
- Limits: indicative models only. The tool does not select or size the screw, buckets, drive, casing or capacity. Product simulation is switched off for routes that contain them, and the result says "Engineering review required". The recommendation is "Custom / engineered".

## Phone control by QR code (live monitoring and editing)
Every conveyor you generate gets its own QR code, linked to that project.
1. Log in on the PC, build or load a conveyor and go to the results page (Step 5). A **Phone monitoring & remote editing** card appears with the **Project ID** (UCP-xxxxxxxx) and a QR code. It is created automatically.
2. The QR is made as soon as you reach Step 2 (small QR button at the bottom left of the screen; tap it to enlarge), so the phone can follow from the first step to the end. On the results page the card folds and unfolds: tap its title. The card has two tabs: **Edit** (QR + link that lets the phone change the conveyor) and **View** (read-only QR + link). Each QR can be **downloaded** (PNG or SVG), **printed**, **copied** or **shared**. The header button **Phone control (QR)** opens the same thing.
3. Scan the QR with the phone camera. The same conveyor opens on the phone: a live 3D preview stays on top at every step (rotate, zoom, pan, animation), all parameters below. A bottom bar shows **Save**, **Parts** (component dimensions and positions) and **Exit**.
4. Change length, width, height, angles, segments, belt, speed, motor, movable position, truck and so on on either device. The other follows within about a second. Changes are saved automatically; **Save** forces a save.
5. If both devices change the same value at once, the version that arrived last on that device is kept and a message is shown; changes to different values are merged. A view-only phone cannot change anything.
6. Scan the same QR again at any time to re-open the project (the project link is kept for 30 days after the last change).
7. **Stop phone control** ends the link. **Reset** or **Load JSON** starts a new project: the old QR stops and a new one appears.
- Needs the backend (same service as login) and a login on the PC. The phone does not log in: the long random link is the key. Anyone with the **Edit** link can change the conveyor; share the **View** link with people who should only watch.
- Only the conveyor inputs are stored on the server (never contact details, results or prices), for 30 days. Nothing is saved in the browser (localStorage).
- Sync checks the server about once a second (not a permanent connection). Each device keeps its own 3D camera angle and current step.
## Conveyor type cards and roller conveyor (new)
Step 1 now has a **Conveyor type** row, matching the Ultraplast types chart: **Automatic, Belt, Plastic modular, Inclined, Roller, Slat chain, Bucket elevator, Screw conveyor**.
- Belt, Plastic modular, Roller and Slat chain set the existing **Conveyor category** (you can still change it in step 4, e.g. to a gravity or curved roller). **Automatic** lets the tool recommend from your product and conditions.
- **Inclined** sets the Inclined layout and category. **Bucket elevator** and **Screw conveyor** set the route layout. Changing type or layout replaces the segment list after asking you.
- **Roller conveyors are now drawn**: rollers across the width at a pitch, in the 3D view, plan, side elevation, DXF/SVG and schedule. Enter **Roller pitch** and **Roller diameter** in step 4 (tick Advanced) or leave them blank: blank sizes are drawn as grey placeholders and noted. An unpowered gravity roller has no motor.
- The tool does not select or size rollers, frame, drive or capacity: "Engineering review required". Rollers on curved sections are drawn straight, not tapered.
- Example files: `examples/roller-conveyor.json`, `examples/gravity-roller-conveyor.json`.


## Download video (3D and 2D, conveyor running)
On the results page (Step 5), under the 3D / simulation card, the card **Download video** makes a video of the conveyor you are looking at (same inputs, same movable-conveyor positions). The camera does not move or rotate: each view is fixed and the conveyor and products run.
- **Full video**: the 3D view, then the 2D plan view (from above), then the 2D side view. About 16 seconds with the default setting.
- Or only one part: **3D only**, **2D plan only**, **2D side only**. Choose the time for the 3D view (8, 12 or 20 s); the 2D views take half of that.
- The header shows ULTRAPLAST, the project name and the view name; the footer says the picture is indicative only.
- The video is recorded live in your own browser (nothing is uploaded) and takes as long as the video itself. Keep the tab open and on screen until the bar finishes. Press **Cancel** to stop.
- When it is ready you can play it on the page and press **Download** (MP4 in Chrome/Edge 126+ and Safari; otherwise WebM, which plays in Chrome, Edge, Firefox and VLC). On phones with sharing support there is also a **Share** button.
- The 3D view you are using is not touched while the video is made. Everything else in the planner is unchanged.
