// A. "What are we learning" (one plain sentence) and F. "Where it's used" for every concept.
// Kept in one place so every lesson follows the same structure; merged into the registry.
export const extras: Record<string, { lead: string; application: string }> = {
  'completing-square': {
    lead: 'Completing the square rewrites x² + bx as a perfect square minus a small corner, which turns any quadratic into a form you can solve or graph at a glance.',
    application: 'It gives the quadratic formula, finds the vertex of every parabola, and puts circles and ellipses into standard form in geometry and physics.',
  },
  derivative: {
    lead: 'The derivative measures how fast a quantity is changing at one exact instant: the slope of a curve at a single point.',
    application: 'A speedometer shows a derivative of distance. Engineers use derivatives for cooling and flow rates, and economists for the cost of one more unit.',
  },
  limits: {
    lead: 'A limit describes the value a function approaches as its input gets closer and closer to a point, even if the function never reaches it there.',
    application: 'Limits are the foundation of derivatives and integrals, and they describe what happens near breaking points, such as a bridge load or a circuit at resonance.',
  },
  riemann: {
    lead: 'A definite integral adds up thin strips under a curve; as the strips get thinner, the sum becomes the exact area.',
    application: 'Integrals add up anything that accumulates: distance from a speed, water from a flow rate, or the energy a solar panel collects over a day.',
  },
  'solid-of-revolution': {
    lead: 'Spinning a flat region around an axis sweeps out a solid, and its volume is the sum of thin discs or nested shells.',
    application: 'Engineers use it to find the volume of tanks, bottles, lenses and turned machine parts made on a lathe.',
  },
  'motion-derivatives': {
    lead: 'Velocity is the rate of change of position, and acceleration is the rate of change of velocity: two derivatives describe every motion along a road.',
    application: 'Cars, phones and aircraft compute velocity and acceleration from position sensors for navigation, airbags and cruise control.',
  },
  'chain-rule': {
    lead: 'When one quantity drives another that drives a third, the rates multiply: that is the chain rule.',
    application: 'It sets gear and pulley ratios, converts rates between units, and is how neural networks learn (backpropagation).',
  },
  'product-rule': {
    lead: 'When two changing quantities are multiplied, the product changes by two strips plus a tiny corner; that picture is the product rule.',
    application: 'It is used for growing areas and volumes, revenue as price times quantity, and power as voltage times current.',
  },
  extrema: {
    lead: 'A curve has peaks and valleys where its slope is zero, and its bending (concavity) tells which is which.',
    application: 'Finding maximum and minimum values designs the strongest beam, the cheapest can, or the most profitable price.',
  },
  'implicit-differentiation': {
    lead: 'Some curves, like circles, are given by an equation rather than y = f(x); implicit differentiation still finds their slope at every point.',
    application: 'It handles orbits, lens shapes and related rates such as how fast a ladder slides or a balloon grows.',
  },
  'vector-operations': {
    lead: 'Vectors have a size and a direction; adding, scaling and multiplying them describes forces, motion and geometry in 3D.',
    application: 'Game engines, robotics and structural engineering add forces and use dot and cross products for angles, work and torque.',
  },
  'matrix-2d': {
    lead: 'A 2 by 2 matrix moves the whole plane at once: its columns show where the axis arrows land, and its determinant says how areas scale.',
    application: 'Image editing, computer graphics and maps use these matrices to rotate, scale and shear pictures.',
  },
  'matrix-3d': {
    lead: 'A 3 by 3 matrix moves every point of space at once: its columns say where the three axis arrows land, and its determinant says how volumes scale.',
    application: 'Every 3D game and animation moves its models with matrices like these, and engineers use them to describe how materials stretch and shear.',
  },
  eigenvectors: {
    lead: 'Eigenvectors are the special directions that a matrix only stretches, never turns; the eigenvalues are the stretch factors.',
    application: 'They find the natural vibration modes of bridges and buildings, rank web pages, and compress data in image and face recognition.',
  },
  'linear-systems': {
    lead: 'Each linear equation in three unknowns is a plane; solving the system means finding where all the planes meet.',
    application: 'Systems of equations balance chemical reactions, solve electrical circuits, and fit models to data in every science.',
  },
  'solids-lab': {
    lead: 'Solid shapes can be built face by face and unfolded into flat nets, which shows where their surface area and volume formulas come from.',
    application: 'Packaging design, architecture and 3D printing all rely on nets, surface areas and volumes of solids.',
  },
  'conic-sections': {
    lead: 'Slicing a double cone with a plane at different angles gives a circle, an ellipse, a parabola or a hyperbola.',
    application: 'Planets move on ellipses, satellite dishes and headlights are parabolic, and some navigation systems use hyperbolas.',
  },
  'cross-sections': {
    lead: 'Cutting a solid into thin slices and adding their areas gives its volume; equal slices everywhere mean equal volumes.',
    application: 'Medical CT and MRI scans build 3D images from cross-sections, and engineers compute volumes of irregular parts the same way.',
  },
  pythagoras: {
    lead: 'In a right triangle, the square on the longest side has exactly the area of the squares on the other two sides together.',
    application: 'Builders check right angles with it, and it gives distances on maps, screens and in GPS positioning.',
  },
  'unit-circle': {
    lead: 'A point turning around a circle of radius one has coordinates cos θ and sin θ; tracking them over time draws the sine wave.',
    application: 'Sine waves describe sound, alternating current, tides and anything that turns or vibrates.',
  },
  'galton-board': {
    lead: 'Many small random bounces left or right add up to a predictable bell-shaped pile.',
    application: 'The same effect explains measurement errors, heights in a population and why averages are reliable in polls and quality control.',
  },
  'dice-experiment': {
    lead: 'A single roll is unpredictable, but over many rolls the frequencies settle on fixed probabilities: the law of large numbers.',
    application: 'Insurance, casinos, weather forecasts and clinical trials rely on frequencies becoming stable over many repetitions.',
  },
  'normal-distribution': {
    lead: 'The normal distribution is the bell curve: most values sit near the average and fewer appear the further you go out.',
    application: 'It is used for test scores, measurement errors, manufacturing tolerances and risk in finance.',
  },
  'spring-mass': {
    lead: 'A mass on a spring is pulled back toward rest by a force proportional to its stretch, and friction makes the swings die away.',
    application: 'Car suspensions, building dampers against earthquakes and phone vibration motors are all tuned spring–mass–damper systems.',
  },
  pendulum: {
    lead: 'A pendulum swings because gravity always pulls it back toward the middle; the time for one swing depends on its length.',
    application: 'Pendulum clocks kept time for three centuries, and the same idea explains swings, crane loads and seismometers.',
  },
  collisions: {
    lead: 'When objects collide, their total momentum stays the same; how bouncy the collision is decides how the motion is shared afterwards.',
    application: 'Car crash safety, billiards, rocket staging and particle physics experiments all use conservation of momentum.',
  },
  'rotational-motion': {
    lead: 'A torque makes things spin faster, and the moment of inertia measures how hard an object is to spin up: τ = Iα.',
    application: 'Flywheels store energy, engineers size motors and brakes with it, and figure skaters spin faster by pulling in their arms.',
  },
  'circular-motion': {
    lead: 'Moving in a circle needs a force toward the centre; let go, and the object flies off along the tangent.',
    application: 'It sets the safe speed on curved roads, the design of centrifuges and roller coasters, and satellite orbits.',
  },
  projectile: {
    lead: 'A thrown ball moves sideways at a steady speed while gravity changes its vertical speed, so its path is a parabola.',
    application: 'The same equations aim a basketball shot, set the angle of a garden sprinkler and estimate where a long jumper lands.',
  },
  'transverse-longitudinal': {
    lead: 'In a wave, each particle only wobbles around its own place while the pattern travels: sideways in transverse waves, back and forth in longitudinal ones.',
    application: 'Sound is a longitudinal wave, light and guitar strings are transverse, and earthquakes send both kinds through the ground.',
  },
  'standing-waves': {
    lead: 'Two identical waves moving in opposite directions add up to a standing wave with points that never move, called nodes.',
    application: 'Guitar, violin and piano strings, organ pipes and microwave ovens all work with standing waves.',
  },
  interference: {
    lead: 'Waves from two sources add up: where crests meet crests they reinforce, where crests meet troughs they cancel.',
    application: 'Noise-cancelling headphones, Wi-Fi antennas and the colours of soap bubbles all come from interference.',
  },
  'superposition-beats': {
    lead: 'Two tones of slightly different pitch add up to a sound whose loudness pulses: these pulses are called beats.',
    application: 'Musicians tune instruments by listening for beats, and radios use the same mixing idea to select stations.',
  },
  'electric-field': {
    lead: 'Electric charges create a field around them that pushes and pulls other charges; field lines show its direction.',
    application: 'Capacitors, touch screens, lightning rods and inkjet printers are designed with electric fields.',
  },
  'magnetic-field': {
    lead: 'An electric current in a wire creates a magnetic field that circles the wire and weakens with distance.',
    application: 'Electromagnets, electric motors, transformers and MRI scanners all rely on fields made by currents.',
  },
  'vector-field': {
    lead: 'A vector field gives an arrow at every point, like wind or water flow; divergence measures spreading out and curl measures swirling.',
    application: 'Weather maps, ocean currents, aircraft design and electromagnetism are all described with vector fields.',
  },
  'surface-flux': {
    lead: 'Flux measures how much of a flow passes through a surface, adding up the flow through many small patches.',
    application: 'It gives the air flowing through a filter, heat leaving a wall, and the electric flux in Gauss’s law.',
  },
  gradient: {
    lead: 'On a landscape, the gradient arrow points straight uphill and its length says how steep the steepest climb is.',
    application: 'Hikers read it from contour maps, and machine learning follows the negative gradient to train models.',
  },
  'critical-points': {
    lead: 'On a surface, peaks, pits and saddle points are where the ground is flat; the curvature tells them apart.',
    application: 'Engineers and economists use it to find best designs and prices, and chemists to find stable molecule shapes.',
  },
  tesseract: {
    lead: 'A tesseract is the four-dimensional version of a cube; we can study it through its 3D shadows and slices.',
    application: 'Four or more dimensions appear in physics (space-time), in data science with many variables, and in computer graphics.',
  },
  'fourier-series': {
    lead: 'Any repeating wave can be built by adding simple sine waves, like circles turning on circles.',
    application: 'MP3 and JPEG compression, phone signals, music synthesizers and medical imaging all use Fourier series.',
  },
}
