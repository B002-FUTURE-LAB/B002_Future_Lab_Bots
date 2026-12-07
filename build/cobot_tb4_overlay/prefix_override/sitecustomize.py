import sys
if sys.prefix == '/usr':
    sys.real_prefix = sys.prefix
    sys.prefix = sys.exec_prefix = '/home/future-lab/B002_Future_Lab_Bots/install/cobot_tb4_overlay'
