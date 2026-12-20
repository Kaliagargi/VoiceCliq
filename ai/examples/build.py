"""Optional regeneration only. Requires reportlab."""
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas

c = Canvas(str(Path(__file__).with_name("curves.pdf")), pagesize=(600,740), invariant=1)
c.setTitle("A shared minimum")
c.setFillColorRGB(.05,.16,.25)
c.setFont("Helvetica-Bold",26)
c.drawString(48,678,"A shared minimum")
c.setFont("Helvetica",14)
c.drawString(48,640,"f(x) = (x - 2)^2 - 3")
c.drawString(48,612,"g(x) = 5(x - 2)^2 - 3")
c.drawString(48,580,"Which curve rises more quickly away from the vertex?")
c.line(85,200,540,200)
c.line(90,115,90,535)
for x in range(5):
    c.drawString(85+105*x,178,str(x))
for y in [-3,2,7,12,17]:
    c.drawRightString(76,195+19*y,str(y))
for a,color,label in [(1,(.05,.31,.67),"f"),(5,(.70,.22,.1),"g")]:
    c.setStrokeColorRGB(*color)
    c.setFillColorRGB(*color)
    c.setLineWidth(2.5)
    c.setDash([] if a==1 else [6,4])
    c.bezier(90,200+19*(4*a-3),230,200-19*(4*a/3+3),370,200-19*(4*a/3+3),510,200+19*(4*a-3))
    c.drawString(520,200+19*(4*a-3),label)
c.setFillColorRGB(.05,.16,.25)
c.drawString(48,88,"Try x = 2 and x = 3. Compare the heights at each position.")
c.drawString(48,55,"VoiceClicq    /    Practice sheet 01")
c.save()
